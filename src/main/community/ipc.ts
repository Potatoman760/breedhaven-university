import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { z } from 'zod'
import { CARD_SUFFIX, ListingQuerySchema, ListingTextSchema, ReportSchema, StarsSchema, type Me, type ShareCard } from '../../shared/community'
import { t } from '../../shared/i18n'
import { IPC } from '../../shared/ipc'
import type { PackPreview } from '../../shared/packs'
import type { CommunityDownload } from '../../shared/types'
import { CivitaiKeyStore, type SecretCipher } from '../comfy/downloads'
import type { PackFolder } from '../content/packFolder'
import { readCard } from './card'
import { CommunityClient, CommunityRefusal } from './client'
import { downloadPack } from './download'

const POLL_MS = 2000
const SIGN_IN_MS = 5 * 60 * 1000
const COVER_KEY = /^[A-Za-z0-9_-]+\.jpg$/

interface Deps {
  userData: string
  cipher?: SecretCipher
  /** Where the listing is. */
  base: string
  /** Opens a pack the way Edit > Packs does, to be looked over before it is imported: what importing it would do. */
  openPack(file: string): Promise<PackPreview>
  /** Where packs and their cards are kept, and the card made last. */
  packFolder: PackFolder
}

/**
 * The window's way to the community listing: browsing, signing in with Discord, listing a card, rating and reporting,
 * and downloading a pack into the import Edit > Packs has. The token is kept here, encrypted as the Civitai key is.
 */
export function registerCommunityIpc({ userData, cipher, base, openPack, packFolder }: Deps): { serveCover(request: Request): Promise<Response> } {
  // A small file of its own, as the Civitai key has: the same keeping serves.
  const session = new CivitaiKeyStore(join(userData, 'community.json'), cipher)
  const client = new CommunityClient(base, () => session.get())
  const coverDir = join(userData, 'community-covers')

  /** Runs a call; a token the listing no longer knows is forgotten. */
  async function signed<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch (error) {
      if (error instanceof CommunityRefusal && error.code === 'notSignedIn') session.set('')
      throw error
    }
  }

  ipcMain.handle(IPC.communityStatus, async (): Promise<{ me?: Me; error?: string }> => {
    if (!session.get()) return {}
    try {
      return { me: await signed(() => client.me()) }
    } catch (error) {
      return error instanceof CommunityRefusal ? {} : { error: (error as Error).message }
    }
  })

  // The sign-in under way. Asked again while it is, the same one is waited on and its page opened again: starting
  // another would leave the browser tab already open signing in for a game that no longer asks.
  let signingIn: { stop: AbortController; page: string; done: Promise<Me> } | null = null
  ipcMain.handle(IPC.communitySignIn, async (): Promise<Me> => {
    if (signingIn) {
      await shell.openExternal(signingIn.page)
      return signingIn.done
    }
    const stop = new AbortController()
    const verifier = randomBytes(32).toString('base64url')
    const page = client.signInPage(createHash('sha256').update(verifier).digest('hex'))
    const done = waitForSignIn(verifier, stop)
    const mine = { stop, page, done }
    signingIn = mine
    void done.finally(() => {
      if (signingIn === mine) signingIn = null
    }).catch(() => undefined)
    await shell.openExternal(page)
    return done
  })

  /** Asks every little while until the player has been through Discord, gives up, or it has taken too long. */
  async function waitForSignIn(verifier: string, stop: AbortController): Promise<Me> {
    const until = Date.now() + SIGN_IN_MS
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      if (stop.signal.aborted) throw new Error(t('community.signIn.stopped'))
      let token: string | undefined
      try {
        token = await client.poll(verifier)
      } catch (error) {
        // Not there yet: the browser has not reached the listing.
        if (error instanceof CommunityRefusal && error.code === 'notFound') continue
        throw error
      }
      if (token) {
        session.set(token)
        return await client.me()
      }
    }
    throw new Error(t('community.signIn.timedOut'))
  }
  ipcMain.handle(IPC.communityCancelSignIn, () => signingIn?.stop.abort())
  ipcMain.handle(IPC.communitySignOut, async () => {
    await client.signOut()
    session.set('')
  })

  ipcMain.handle(IPC.communityList, (_event, raw: unknown) => client.list(ListingQuerySchema.parse(raw)))
  ipcMain.handle(IPC.communityGet, (_event, raw: unknown) => signed(() => client.get(z.string().max(64).parse(raw))))
  ipcMain.handle(IPC.communityMine, () => signed(() => client.mine()))

  // The card picked to be listed, read and checked here, so that the window never names a file.
  let pickedCard: { card: ShareCard; cover: Buffer } | null = null
  ipcMain.handle(IPC.communityPickCard, async (event, raw: unknown): Promise<{ card?: ShareCard; cover?: string; error?: string } | null> => {
    // The card just made in Edit > Packs, for listing it straight after: no dialog.
    const last = z.boolean().optional().parse(raw) ? packFolder.lastCard : null
    let file = last ?? undefined
    if (!file) {
      const window = BrowserWindow.fromWebContents(event.sender)
      const options = {
        defaultPath: packFolder.get(),
        properties: ['openFile' as const],
        filters: [{ name: t('community.publish.cards'), extensions: [CARD_SUFFIX.slice(1)] }, { name: t('editor.packs.zipFiles'), extensions: ['zip'] }]
      }
      const picked = await (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options))
      file = picked.filePaths[0]
      if (picked.canceled || !file) return null
      packFolder.remember(file)
    }
    try {
      pickedCard = await readCard(file)
      return { card: pickedCard.card, cover: `data:image/jpeg;base64,${pickedCard.cover.toString('base64')}` }
    } catch (error) {
      pickedCard = null
      return { error: (error as Error).message }
    }
  })
  ipcMain.handle(IPC.communityPublish, (_event, raw: unknown) => {
    const text = ListingTextSchema.parse(raw)
    if (!pickedCard) throw new Error(t('editor.packs.notACard'))
    const card = pickedCard
    return signed(async () => {
      const listing = await client.publish(text, card)
      pickedCard = null
      return listing
    })
  })
  ipcMain.handle(IPC.communityUpdate, (_event, raw: unknown) => {
    const { id, text, withCard } = z.object({ id: z.string().max(64), text: ListingTextSchema, withCard: z.boolean() }).parse(raw)
    const card = withCard ? pickedCard : null
    if (withCard && !card) throw new Error(t('editor.packs.notACard'))
    return signed(async () => {
      const listing = await client.update(id, text, card ?? undefined)
      if (card) pickedCard = null
      return listing
    })
  })
  ipcMain.handle(IPC.communityRemove, (_event, raw: unknown) => {
    const { id, asAdmin } = z.object({ id: z.string().max(64), asAdmin: z.boolean() }).parse(raw)
    return signed(() => client.remove(id, asAdmin))
  })
  ipcMain.handle(IPC.communityRate, (_event, raw: unknown) => {
    const { id, stars } = z.object({ id: z.string().max(64), ...StarsSchema.shape }).parse(raw)
    return signed(() => client.rate(id, stars))
  })
  ipcMain.handle(IPC.communityReport, (_event, raw: unknown) => {
    const { id, reason } = z.object({ id: z.string().max(64), ...ReportSchema.shape }).parse(raw)
    return signed(() => client.report(id, reason))
  })
  ipcMain.handle(IPC.communityReported, () => signed(() => client.reported()))
  ipcMain.handle(IPC.communityRestore, (_event, raw: unknown) => signed(() => client.restore(z.string().max(64).parse(raw))))
  ipcMain.handle(IPC.communityBan, (_event, raw: unknown) => signed(() => client.ban(z.string().max(64).parse(raw))))

  // One download at a time, into a folder of its own that goes when the next one starts.
  let downloading: AbortController | null = null
  let downloadDir: string | null = null
  ipcMain.handle(IPC.communityDownload, async (event, raw: unknown): Promise<CommunityDownload> => {
    const listing = await client.get(z.string().max(64).parse(raw))
    downloading?.abort()
    const stop = new AbortController()
    downloading = stop
    if (downloadDir) rmSync(downloadDir, { recursive: true, force: true })
    downloadDir = mkdtempSync(join(tmpdir(), 'breedhaven-community-'))
    const file = join(downloadDir, 'pack.zip')
    try {
      const got = await downloadPack(listing.url, file, listing.card.packBytes, (progress) => !event.sender.isDestroyed() && event.sender.send(IPC.communityDownloadProgress, progress), stop.signal)
      if (!got.ok) {
        // A page and not the zip: the player downloads it there, and imports it as any pack.
        if (got.notDirect) await shell.openExternal(listing.url)
        return { error: got.message, ...(got.notDirect && { notDirect: true }) }
      }
      void client.downloaded(listing.id)
      try {
        return { preview: await openPack(file), hashMatches: got.sha256 === listing.card.packSha256 }
      } catch (error) {
        return { error: (error as Error).message }
      }
    } finally {
      if (downloading === stop) downloading = null
    }
  })
  ipcMain.handle(IPC.communityCancelDownload, () => downloading?.abort())

  /** A listing's cover, for `content://community/<key>`: fetched once, then kept. A cover's key changes with it. */
  async function serveCover(request: Request): Promise<Response> {
    const key = decodeURIComponent(new URL(request.url).pathname.replace(/^\//, ''))
    if (!COVER_KEY.test(key)) return new Response(null, { status: 404 })
    const kept = join(coverDir, key)
    if (existsSync(kept)) return new Response(readFileSync(kept), { headers: { 'content-type': 'image/jpeg' } })
    try {
      const response = await client.cover(key)
      if (!response.ok) return new Response(null, { status: response.status })
      const bytes = Buffer.from(await response.arrayBuffer())
      mkdirSync(coverDir, { recursive: true })
      writeFileSync(kept, bytes)
      return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } })
    } catch {
      return new Response(null, { status: 502 })
    }
  }

  return { serveCover }
}
