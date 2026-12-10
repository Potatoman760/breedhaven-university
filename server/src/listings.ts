import {
  ListingQuerySchema,
  ListingTextSchema,
  MAX_COVER_BYTES,
  COVER_WIDTH,
  COVER_HEIGHT,
  ReportSchema,
  ShareCardSchema,
  StarsSchema,
  rankScore,
  type Listing,
  type ListingText,
  type ShareCard
} from '../../src/shared/community'
import { signedIn, whoIs, type User } from './auth'
import type { Env } from './env'
import { Refusal, bodyJson, boundedBody, json, randomToken } from './http'

const PAGE_SIZE = 24
/** How often a listing may be reported before it is taken down to wait for an admin. */
export const REPORTS_TO_HIDE = 5
/** How many listings one player may put up in a day. */
const LISTINGS_A_DAY = 10
/** How many listings one player may have up at once. */
export const ACTIVE_LISTINGS = 30
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024
const DAY_MS = 24 * 60 * 60 * 1000

/** What one account may do in a day, counted exactly in D1; the edge limits only slow traffic down. */
export const ALLOWANCES = { edit: 30, rate: 60, report: 5 } as const

/** A report counts toward hiding only from a Discord account this old, in the community this long, with few dismissed reports. */
const CREDIBLE_DISCORD_MS = 30 * DAY_MS
const CREDIBLE_MEMBER_MS = 7 * DAY_MS
const DISMISSALS_TO_DISTRUST = 3

interface ListingRow {
  id: string
  owner_id: string
  owner_name: string
  card: string
  url: string
  description: string
  tags: string
  language: string
  cover: string
  rating_sum: number
  rating_count: number
  downloads: number
  reports: number
  hidden: number
  removed: number
  created_at: string
  updated_at: string
}

const SELECT = 'SELECT l.*, u.name AS owner_name FROM listings l JOIN users u ON u.id = l.owner_id'

function toListing(row: ListingRow, myStars?: number): Listing {
  return {
    id: row.id,
    owner: { id: row.owner_id, name: row.owner_name },
    card: JSON.parse(row.card) as ShareCard,
    url: row.url,
    description: row.description,
    tags: row.tags.split(',').filter(Boolean),
    language: row.language,
    cover: row.cover,
    rating: { average: row.rating_count > 0 ? Math.round((row.rating_sum / row.rating_count) * 100) / 100 : 0, count: row.rating_count },
    downloads: row.downloads,
    reports: row.reports,
    hidden: row.hidden === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(myStars && { myStars })
  }
}

/** Takes one of a day's allowance of `kind` for the player, or refuses when it is spent. */
async function allow(env: Env, user: User, kind: keyof typeof ALLOWANCES): Promise<void> {
  const now = Date.now()
  const taken = await env.DB.prepare(`INSERT INTO actions (user_id, kind, created_at) SELECT ?, ?, ? WHERE
    (SELECT COUNT(*) FROM actions WHERE user_id = ? AND kind = ? AND created_at >= ?) < ?`)
    .bind(user.id, kind, now, user.id, kind, now - DAY_MS, ALLOWANCES[kind]).run()
  if (!taken.meta.changes) throw new Refusal('tooMany')
}

/** When a Discord account was made, read from its id; undefined for an id that is not Discord's. */
export function discordCreated(id: string): number | undefined {
  if (!/^\d{15,20}$/.test(id)) return undefined
  return Number(BigInt(id) >> BigInt(22)) + 1420070400000
}

async function credibleReporter(env: Env, user: User): Promise<boolean> {
  const row = await env.DB.prepare('SELECT created_at, dismissed_reports FROM users WHERE id = ?').bind(user.id).first<{ created_at: string; dismissed_reports: number }>()
  const discord = discordCreated(user.id)
  const now = Date.now()
  return !!row && discord !== undefined && now - discord >= CREDIBLE_DISCORD_MS &&
    now - Date.parse(row.created_at) >= CREDIBLE_MEMBER_MS && row.dismissed_reports < DISMISSALS_TO_DISTRUST
}

const logged = (env: Env, admin: User, action: string, target: string, detail = '') =>
  env.DB.prepare('INSERT INTO moderation_log (admin_id, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?)').bind(admin.id, action, target, detail, Date.now())

/** What a search looks in: the pack's name, its characters' names and its tags. */
const searchText = (card: ShareCard, text: ListingText) => [card.packName, ...card.characters.map((who) => who.name), ...text.tags].join(' ').toLowerCase()

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`)

const ORDER = { new: 'l.created_at DESC', top: 'l.score DESC, l.rating_count DESC', downloads: 'l.downloads DESC' } as const

export async function listListings(env: Env, url: URL): Promise<Response> {
  const parsed = ListingQuerySchema.safeParse(Object.fromEntries(url.searchParams))
  if (!parsed.success) throw new Refusal('badRequest')
  const { q, tag, sort, cursor } = parsed.data
  if (cursor !== undefined && !/^\d{1,6}$/.test(cursor)) throw new Refusal('badRequest')
  const offset = Number(cursor ?? 0)
  const where = ['l.removed = 0', 'l.hidden = 0']
  const values: unknown[] = []
  if (q) {
    where.push("l.search LIKE ? ESCAPE '\\'")
    values.push(`%${escapeLike(q.toLowerCase())}%`)
  }
  if (tag) {
    where.push('l.tags LIKE ?')
    values.push(`%,${tag},%`)
  }
  const rows = await env.DB.prepare(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY ${ORDER[sort]}, l.id LIMIT ? OFFSET ?`)
    .bind(...values, PAGE_SIZE + 1, offset)
    .all<ListingRow>()
  const listings = rows.results.slice(0, PAGE_SIZE).map((row) => toListing(row))
  return json({ listings, ...(rows.results.length > PAGE_SIZE && { next: String(offset + PAGE_SIZE) }) })
}

async function findListing(env: Env, id: string): Promise<ListingRow> {
  const row = await env.DB.prepare(`${SELECT} WHERE l.id = ? AND l.removed = 0`).bind(id).first<ListingRow>()
  if (!row) throw new Refusal('notFound')
  return row
}

export async function getListing(env: Env, request: Request, id: string): Promise<Response> {
  const row = await findListing(env, id)
  const user = await whoIs(env, request)
  // One taken down waits for an admin; its owner still sees it.
  if (row.hidden && user?.id !== row.owner_id && !user?.admin) throw new Refusal('notFound')
  const mine = user && (await env.DB.prepare('SELECT stars FROM ratings WHERE listing_id = ? AND user_id = ?').bind(id, user.id).first<{ stars: number }>())
  return json(toListing(row, mine?.stars))
}

export async function getCover(env: Env, key: string): Promise<Response> {
  if (!/^[A-Za-z0-9_-]{12}-[A-Za-z0-9_-]{16}\.jpg$/.test(key)) throw new Refusal('notFound')
  const visible = await env.DB.prepare('SELECT 1 FROM listings WHERE id = ? AND cover = ? AND removed = 0 AND hidden = 0')
    .bind(key.slice(0, 12), key).first()
  if (!visible) throw new Refusal('notFound')
  const cover = await env.COVERS.get(key)
  if (!cover) throw new Refusal('notFound')
  return new Response(cover.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', etag: cover.httpEtag } })
}

/** What is uploaded with a listing: what the maker says of it, and a card with its cover if there is a new one. */
async function readUpload(request: Request, needCard: boolean): Promise<{ text: ListingText; card?: ShareCard; cover?: Uint8Array }> {
  let form: FormData
  try {
    form = await (await boundedBody(request, MAX_UPLOAD_BYTES)).formData()
  } catch {
    throw new Refusal('badRequest')
  }
  const field = (name: string): unknown => {
    const value = form.get(name)
    if (typeof value !== 'string') return undefined
    try {
      return JSON.parse(value)
    } catch {
      throw new Refusal('badRequest')
    }
  }
  const text = ListingTextSchema.safeParse(field('text'))
  if (!text.success) throw new Refusal('badRequest')
  const rawCard = field('card')
  const coverFile = form.get('cover')
  if (rawCard === undefined && !needCard) return { text: { ...text.data, tags: [...new Set(text.data.tags)] } }
  const card = ShareCardSchema.safeParse(rawCard)
  if (!card.success) throw new Refusal('badCard')
  if (!coverFile || typeof coverFile === 'string') throw new Refusal('badCover')
  const cover = new Uint8Array(await coverFile.arrayBuffer())
  if (cover.length > MAX_COVER_BYTES || cover.length < 8 || cover.at(-2) !== 0xff || cover.at(-1) !== 0xd9 || cover[0] !== 0xff || cover[1] !== 0xd8 || cover[2] !== 0xff) throw new Refusal('badCover')
  return { text: { ...text.data, tags: [...new Set(text.data.tags)] }, card: card.data, cover }
}

async function putCover(env: Env, user: User, id: string, cover: Uint8Array): Promise<string> {
  const file = new Blob([new Uint8Array(cover)])
  const info = await env.IMAGES.info(file.stream()).catch(() => null)
  if (info?.format !== 'image/jpeg' || info.width !== COVER_WIDTH || info.height !== COVER_HEIGHT) throw new Refusal('badCover')

  // Reserve before processing. A failed transformation might still be billed.
  const limit = Number(env.COVER_LIMIT)
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Refusal('tooMany')
  const reserved = await env.DB.prepare(`INSERT INTO cover_usage (owner_id, created_at)
    SELECT ?, unixepoch() WHERE
      (SELECT COUNT(*) FROM cover_usage WHERE owner_id = ? AND created_at >= unixepoch('now','-1 day')) < ?
      AND (SELECT COUNT(*) FROM cover_usage WHERE created_at >= unixepoch('now','start of month')) < ?`)
    .bind(user.id, user.id, LISTINGS_A_DAY, limit).run()
  if (!reserved.meta.changes) throw new Refusal('tooMany')
  const image = await env.IMAGES.input(file.stream()).output({ format: 'image/jpeg', quality: 85 }).catch(() => null)
  const response = image?.response()
  if (!response?.ok || response.headers.get('content-type') !== 'image/jpeg') throw new Refusal('badCover')
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!bytes.length || bytes.length > MAX_COVER_BYTES) throw new Refusal('badCover')
  // Independent keys let a losing concurrent edit clean up only its own object.
  const key = `${id}-${randomToken(12)}.jpg`
  await env.COVERS.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } })
  return key
}

export async function createListing(env: Env, request: Request): Promise<Response> {
  const user = await signedIn(env, request)
  const { text, card, cover } = await readUpload(request, true)
  const id = randomToken(9)
  const now = new Date().toISOString()
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  // Count even deleted listings. Reserve an unpublished row in the same statement as the quota check.
  const reserved = await env.DB.prepare(`INSERT INTO listings
    (id, owner_id, card, search, url, description, tags, language, cover, created_at, updated_at, removed)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 1 WHERE
    (SELECT COUNT(*) FROM listings WHERE owner_id = ? AND created_at >= ?) < ?
    AND (SELECT COUNT(*) FROM listings WHERE owner_id = ? AND removed = 0) < ?`)
    .bind(id, user.id, JSON.stringify(card), searchText(card!, text), text.url, text.description, `,${text.tags.join(',')},`,
      text.language, now, now, user.id, since, LISTINGS_A_DAY, user.id, ACTIVE_LISTINGS).run()
  if (!reserved.meta.changes) throw new Refusal('tooMany')
  let key: string | undefined
  try {
    key = await putCover(env, user, id, cover!)
    const published = await env.DB.prepare('UPDATE listings SET cover = ?, removed = 0 WHERE id = ? AND owner_id IN (SELECT id FROM users WHERE id = ? AND banned = 0)')
      .bind(key, id, user.id).run()
    if (!published.meta.changes) throw new Refusal('banned')
  } catch (error) {
    await env.DB.prepare("DELETE FROM listings WHERE id = ? AND cover = ''").bind(id).run()
    if (key) await env.COVERS.delete(key)
    throw error
  }
  return json(toListing(await findListing(env, id)), 201)
}

export async function updateListing(env: Env, request: Request, id: string): Promise<Response> {
  const user = await signedIn(env, request)
  const row = await findListing(env, id)
  if (row.owner_id !== user.id) throw new Refusal('notYours')
  await allow(env, user, 'edit')
  const { text, card, cover } = await readUpload(request, false)
  const kept = card ?? (JSON.parse(row.card) as ShareCard)
  const key = card && cover ? await putCover(env, user, id, cover) : row.cover
  try {
    const changed = await env.DB.prepare('UPDATE listings SET card = ?, search = ?, url = ?, description = ?, tags = ?, language = ?, cover = ?, updated_at = ? WHERE id = ? AND removed = 0 AND cover = ?')
      .bind(JSON.stringify(kept), searchText(kept, text), text.url, text.description, `,${text.tags.join(',')},`, text.language, key, new Date().toISOString(), id, row.cover)
      .run()
    if (!changed.meta.changes) throw new Refusal('notFound')
  } catch (error) {
    if (key !== row.cover) await env.COVERS.delete(key)
    throw error
  }
  if (key !== row.cover) await env.COVERS.delete(row.cover)
  return json(toListing(await findListing(env, id)))
}

async function remove(env: Env, row: ListingRow): Promise<void> {
  await env.DB.prepare('UPDATE listings SET removed = 1, updated_at = ? WHERE id = ?').bind(new Date().toISOString(), row.id).run()
  await env.COVERS.delete(row.cover)
}

export async function deleteListing(env: Env, request: Request, id: string): Promise<Response> {
  const user = await signedIn(env, request)
  const row = await findListing(env, id)
  if (row.owner_id !== user.id && !user.admin) throw new Refusal('notYours')
  await remove(env, row)
  if (row.owner_id !== user.id) await logged(env, user, 'remove', row.id, row.owner_id).run()
  return json({ ok: true })
}

export async function rateListing(env: Env, request: Request, id: string): Promise<Response> {
  const user = await signedIn(env, request)
  const parsed = StarsSchema.safeParse(await bodyJson(request))
  if (!parsed.success) throw new Refusal('badRequest')
  const row = await findListing(env, id)
  if (row.hidden) throw new Refusal('notFound')
  if (row.owner_id === user.id) throw new Refusal('ownListing')
  await allow(env, user, 'rate')
  await env.DB.prepare('INSERT INTO ratings (listing_id, user_id, stars) VALUES (?, ?, ?) ON CONFLICT(listing_id, user_id) DO UPDATE SET stars = excluded.stars')
    .bind(id, user.id, parsed.data.stars)
    .run()
  // Counted again from the ratings, so that a changed rating can never leave the sums out of step.
  const totals = await env.DB.prepare('SELECT COALESCE(SUM(stars), 0) AS sum, COUNT(*) AS count FROM ratings WHERE listing_id = ?').bind(id).first<{ sum: number; count: number }>()
  const sum = totals?.sum ?? 0
  const count = totals?.count ?? 0
  await env.DB.prepare('UPDATE listings SET rating_sum = ?, rating_count = ?, score = ? WHERE id = ?').bind(sum, count, rankScore(sum, count), id).run()
  return json({ rating: { average: count > 0 ? Math.round((sum / count) * 100) / 100 : 0, count }, myStars: parsed.data.stars })
}

export async function reportListing(env: Env, request: Request, id: string): Promise<Response> {
  const user = await signedIn(env, request)
  const parsed = ReportSchema.safeParse(await bodyJson(request))
  if (!parsed.success) throw new Refusal('badRequest')
  const row = await findListing(env, id)
  if (row.owner_id === user.id) throw new Refusal('ownListing')
  const already = await env.DB.prepare('SELECT 1 AS yes FROM reports WHERE listing_id = ? AND user_id = ?').bind(id, user.id).first()
  if (already) throw new Refusal('alreadyReported')
  await allow(env, user, 'report')
  // Anyone may report, but a handful of new accounts can't take a listing down on their own.
  const credible = (await credibleReporter(env, user)) ? 1 : 0
  await env.DB.batch([
    env.DB.prepare('INSERT INTO reports (listing_id, user_id, reason, created_at, credible) VALUES (?, ?, ?, ?, ?)').bind(id, user.id, parsed.data.reason, new Date().toISOString(), credible),
    env.DB.prepare('UPDATE listings SET reports = reports + 1, credible_reports = credible_reports + ?, hidden = CASE WHEN credible_reports + ? >= ? THEN 1 ELSE hidden END WHERE id = ?')
      .bind(credible, credible, REPORTS_TO_HIDE, row.id)
  ])
  return json({ ok: true })
}

/** Counts a download once per player: the game sends it only after the pack opened as a pack. */
export async function countDownload(env: Env, request: Request, id: string): Promise<Response> {
  const user = await signedIn(env, request)
  const counted = await env.DB.prepare('INSERT OR IGNORE INTO downloads (listing_id, user_id, created_at) SELECT id, ?, ? FROM listings WHERE id = ? AND removed = 0 AND hidden = 0 AND owner_id != ?')
    .bind(user.id, Date.now(), id, user.id).run()
  if (counted.meta.changes) await env.DB.prepare('UPDATE listings SET downloads = downloads + 1 WHERE id = ?').bind(id).run()
  return json({ ok: true })
}

export async function me(env: Env, request: Request): Promise<Response> {
  const user = await signedIn(env, request)
  return json(user)
}

export async function myListings(env: Env, request: Request): Promise<Response> {
  const user = await signedIn(env, request)
  const rows = await env.DB.prepare(`${SELECT} WHERE l.owner_id = ? AND l.removed = 0 ORDER BY l.created_at DESC LIMIT 200`).bind(user.id).all<ListingRow>()
  return json({ listings: rows.results.map((row) => toListing(row)) })
}

async function admin(env: Env, request: Request): Promise<User> {
  const user = await signedIn(env, request)
  if (!user.admin) throw new Refusal('notYours')
  return user
}

export async function reported(env: Env, request: Request): Promise<Response> {
  await admin(env, request)
  const rows = await env.DB.prepare(`${SELECT} WHERE l.removed = 0 AND l.reports > 0 ORDER BY l.hidden DESC, l.credible_reports DESC, l.reports DESC LIMIT 200`).all<ListingRow>()
  const reasons: Record<string, string[]> = Object.fromEntries(rows.results.map((row) => [row.id, []]))
  const said = await env.DB.prepare('SELECT listing_id, reason FROM reports WHERE listing_id IN (SELECT value FROM json_each(?)) ORDER BY created_at')
    .bind(JSON.stringify(Object.keys(reasons))).all<{ listing_id: string; reason: string }>()
  for (const one of said.results) reasons[one.listing_id]?.push(one.reason)
  return json({ listings: rows.results.map((row) => toListing(row)), reasons })
}

/** Puts a reported listing back up, its reports dismissed and held against those who made them. */
export async function restore(env: Env, request: Request, id: string): Promise<Response> {
  const user = await admin(env, request)
  const row = await findListing(env, id)
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET dismissed_reports = dismissed_reports + 1 WHERE id IN (SELECT user_id FROM reports WHERE listing_id = ?)').bind(row.id),
    env.DB.prepare('DELETE FROM reports WHERE listing_id = ?').bind(row.id),
    env.DB.prepare('UPDATE listings SET hidden = 0, reports = 0, credible_reports = 0 WHERE id = ?').bind(row.id),
    logged(env, user, 'restore', row.id, `${row.reports} reports`)
  ])
  return json({ ok: true })
}

/** Bans a player: they are signed out, can't sign in again, and what they listed is taken down. */
export async function ban(env: Env, request: Request, userId: string): Promise<Response> {
  const user = await admin(env, request)
  const theirs = await env.DB.prepare(`${SELECT} WHERE l.owner_id = ? AND l.removed = 0`).bind(userId).all<ListingRow>()
  for (const row of theirs.results) await remove(env, row)
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET banned = 1 WHERE id = ?').bind(userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    logged(env, user, 'ban', userId, `${theirs.results.length} listings removed`)
  ])
  return json({ ok: true })
}
