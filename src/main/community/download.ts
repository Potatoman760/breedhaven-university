import { createHash } from 'node:crypto'
import { rmSync } from 'node:fs'
import { open, statfs } from 'node:fs/promises'
import { dirname } from 'node:path'
import { MAX_DOWNLOAD_BYTES } from '../../shared/community'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { t } from '../../shared/i18n'

/** How far a download has got. */
export interface PackProgress {
  received: number
  total: number
}

export type PackDownload =
  | { ok: true; sha256: string; bytes: number }
  /** `notDirect`: the link is a page and not the zip, to be opened in the browser instead. */
  | { ok: false; notDirect?: boolean; message: string }

/** What a name is found at, for checking where a link goes before it is fetched. */
export type Resolve = (host: string) => Promise<string[]>

const resolveHost: Resolve = async (host) => (await lookup(host, { all: true })).map((one) => one.address)

const MAX_REDIRECTS = 5
// Room over what the card says, for a pack its maker made again since without changing the card.
const SLACK = 1.1
const SLACK_BYTES = 16 * 1024 * 1024

/** Whether an address is on the player's own machine or network, which a link from a stranger has no business reaching. */
export function isPrivateAddress(address: string): boolean {
  const v4 = address.startsWith('::ffff:') ? address.slice(7) : address
  if (isIP(v4) === 4) {
    const [a, b] = v4.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
  }
  const v6 = address.toLowerCase()
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe8') || v6.startsWith('fe9') || v6.startsWith('fea') || v6.startsWith('feb') || v6.startsWith('ff')
}

/** Whether a link may be fetched: on the web, by https, to somewhere that is not the player's own network. */
async function fetchable(link: string, resolve: Resolve): Promise<boolean> {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(host) ? [host] : await resolve(host).catch(() => [])
  return addresses.length > 0 && !addresses.some(isPrivateAddress)
}

/**
 * Downloads a pack from where its maker put it, into `target`. Every hop of a redirect is checked as the link was. A
 * link that gives a web page and not a zip (a file host's download page) is `notDirect`. No bigger than the card says,
 * give or take. Its hash comes back, for the card's to be checked against. Never throws: what went wrong is the message.
 */
export async function downloadPack(
  link: string,
  target: string,
  expectedBytes: number,
  onProgress: (progress: PackProgress) => void,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  resolve: Resolve = resolveHost
): Promise<PackDownload> {
  const fail = (message: string): PackDownload => ({ ok: false, message })
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes <= 0 || expectedBytes > MAX_DOWNLOAD_BYTES) return fail(t('community.download.tooBig'))
  const limit = Math.min(MAX_DOWNLOAD_BYTES, Math.ceil(expectedBytes * SLACK) + SLACK_BYTES)
  const enoughSpace = async (bytes: number) => {
    const disk = await statfs(dirname(target))
    return disk.bavail * disk.bsize >= bytes + 256 * 1024 ** 2
  }
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(60 * 60_000)])
  try {
    let url = link
    let response: Response | undefined
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!(await fetchable(url, resolve))) return fail(t('community.download.badLink'))
      response = await fetchImpl(url, { signal: deadline, redirect: 'manual' })
      const next = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
      if (!next) break
      url = new URL(next, url).toString()
      response = undefined
    }
    if (!response) return fail(t('community.download.badLink'))
    if (!response.ok || !response.body) return fail(t('community.download.badStatus', { status: response.status }))
    if (/text\/html/i.test(response.headers.get('content-type') ?? '')) {
      await response.body.cancel().catch(() => undefined)
      return { ok: false, notDirect: true, message: t('community.download.notDirect') }
    }
    const length = Number(response.headers.get('content-length')) || 0
    if (length > limit || !(await enoughSpace(length || expectedBytes))) {
      await response.body.cancel().catch(() => undefined)
      return fail(t('community.download.tooBig'))
    }

    const total = length || expectedBytes
    const hash = createHash('sha256')
    const out = await open(target, 'w')
    let checkedUntil = 0
    let received = 0
    let told = 0
    let head = Buffer.alloc(0)
    let outcome: PackDownload | undefined
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        // A zip starts "PK": anything else is a page, whatever it said it was.
        if (head.length < 4) {
          head = Buffer.concat([head, Buffer.from(chunk)]).subarray(0, 4)
          if (head.length >= 2 && head.toString('latin1', 0, 2) !== 'PK') {
            outcome = { ok: false, notDirect: true, message: t('community.download.notDirect') }
            break
          }
        }
        received += chunk.length
        if (received > limit) {
          outcome = fail(t('community.download.tooBig'))
          break
        }
        hash.update(chunk)
        if (received > checkedUntil) {
          const block = Math.min(limit - received + chunk.length, Math.max(chunk.length, 32 * 1024 ** 2))
          if (!(await enoughSpace(block))) {
            outcome = fail(t('community.download.tooBig'))
            break
          }
          checkedUntil = received - chunk.length + block
        }
        await out.writeFile(chunk)
        if (Date.now() - told > 250) {
          told = Date.now()
          onProgress({ received, total })
        }
      }
    } finally {
      await out.close()
    }
    if (outcome) {
      rmSync(target, { force: true })
      return outcome
    }
    onProgress({ received, total })
    return { ok: true, sha256: hash.digest('hex'), bytes: received }
  } catch (cause) {
    rmSync(target, { force: true })
    if (signal.aborted) return fail(t('community.download.stopped'))
    return fail(t('community.download.failed', { reason: (cause as Error).message }))
  }
}
