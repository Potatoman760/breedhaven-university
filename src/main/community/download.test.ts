import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { downloadPack, isPrivateAddress, type Resolve } from './download'

const ZIP = Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(2000, 7)])
const target = () => join(mkdtempSync(join(tmpdir(), 'bh-download-')), 'pack.zip')
// Every name is on the web, but for one that is the player's own router.
const resolve: Resolve = async (host) => (host === 'router.example' ? ['192.168.1.1'] : ['93.184.216.34'])
const never = new AbortController().signal

/** A web of fake pages: each address gives what `pages` says. */
function web(pages: Record<string, () => Response>): typeof fetch {
  return async (input) => {
    const page = pages[String(input)]
    return page ? page() : new Response('not here', { status: 404 })
  }
}
const zip = (body: Buffer = ZIP, type = 'application/zip') => () => new Response(new Uint8Array(body), { headers: { 'content-type': type, 'content-length': String(body.length) } })

describe('downloading a listed pack', () => {
  it('caps the claim and the response including slack at 5 GiB', async () => {
    const max = 5 * 1024 ** 3
    const url = 'https://files.example/pack'
    for (const claim of [max, max + 1]) {
      const got = await downloadPack(url, target(), claim, () => undefined, never, web({
        [url]: () => new Response('PK', { headers: { 'content-length': String(max + 1) } })
      }), resolve)
      expect(got.ok).toBe(false)
    }
  })

  it('saves the zip and gives its hash', async () => {
    const file = target()
    const got = await downloadPack('https://files.example/mira.zip', file, ZIP.length, () => undefined, never, web({ 'https://files.example/mira.zip': zip() }), resolve)
    expect(got).toEqual({ ok: true, bytes: ZIP.length, sha256: createHash('sha256').update(ZIP).digest('hex') })
    expect(readFileSync(file)).toEqual(ZIP)
  })

  it('follows a redirect, checking where it goes', async () => {
    const moved = () => new Response(null, { status: 302, headers: { location: 'https://cdn.example/mira.zip' } })
    const got = await downloadPack('https://files.example/mira', target(), ZIP.length, () => undefined, never, web({ 'https://files.example/mira': moved, 'https://cdn.example/mira.zip': zip() }), resolve)
    expect(got.ok).toBe(true)
    const inward = () => new Response(null, { status: 302, headers: { location: 'https://router.example/admin' } })
    const refused = await downloadPack('https://files.example/mira', target(), ZIP.length, () => undefined, never, web({ 'https://files.example/mira': inward }), resolve)
    expect(refused).toEqual({ ok: false, message: "That link can't be downloaded from." })
  })

  it('never reaches the player’s own network, or anything but https', async () => {
    for (const link of ['https://router.example/pack.zip', 'https://127.0.0.1/pack.zip', 'https://[::1]/pack.zip', 'http://files.example/pack.zip', 'file:///C:/pack.zip']) {
      const got = await downloadPack(link, target(), ZIP.length, () => undefined, never, web({}), resolve)
      expect(got.ok).toBe(false)
    }
  })

  it('takes a page for a page, and not for the pack, whatever it says it is', async () => {
    const page = () => new Response('<html>Download</html>', { headers: { 'content-type': 'text/html' } })
    const file = target()
    expect(await downloadPack('https://host.example/p', file, 100, () => undefined, never, web({ 'https://host.example/p': page }), resolve)).toMatchObject({ ok: false, notDirect: true })
    const disguised = zip(Buffer.from('<!DOCTYPE html><html>'), 'application/octet-stream')
    expect(await downloadPack('https://host.example/q', file, 100, () => undefined, never, web({ 'https://host.example/q': disguised }), resolve)).toMatchObject({ ok: false, notDirect: true })
    expect(existsSync(file)).toBe(false)
  })

  it('stops at much more than the card said, and leaves nothing behind', async () => {
    const big = Buffer.concat([Buffer.from('PK'), Buffer.alloc(20 * 1024 * 1024)])
    const file = target()
    const got = await downloadPack('https://files.example/big.zip', file, 100, () => undefined, never, web({ 'https://files.example/big.zip': zip(big) }), resolve)
    expect(got).toMatchObject({ ok: false })
    expect(existsSync(file)).toBe(false)
  })

  it('says it was stopped when it was', async () => {
    const stop = new AbortController()
    stop.abort()
    const refusing: typeof fetch = async (_input, init) => {
      init?.signal?.throwIfAborted()
      return zip()()
    }
    expect(await downloadPack('https://files.example/mira.zip', target(), ZIP.length, () => undefined, stop.signal, refusing, resolve)).toEqual({ ok: false, message: 'Download stopped.' })
  })
})

describe('a private address', () => {
  it('is one of the machine’s or the network’s own', () => {
    for (const address of ['10.0.0.1', '127.0.0.1', '172.16.5.4', '192.168.0.10', '169.254.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:192.168.1.1']) expect(isPrivateAddress(address)).toBe(true)
    for (const address of ['93.184.216.34', '172.32.0.1', '2606:4700::1111']) expect(isPrivateAddress(address)).toBe(false)
  })
})
