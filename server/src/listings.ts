import {
  ListingQuerySchema,
  ListingTextSchema,
  MAX_COVER_BYTES,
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
import { Refusal, bodyJson, json, randomToken, sha256Hex } from './http'

const PAGE_SIZE = 24
/** How often a listing may be reported before it is taken down to wait for an admin. */
export const REPORTS_TO_HIDE = 5
/** How many listings one player may put up in a day. */
const LISTINGS_A_DAY = 10
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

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

/** Throws for a player over the rate limit for writes. */
async function limited(env: Env, user: User): Promise<void> {
  if (env.WRITES && !(await env.WRITES.limit({ key: user.id })).success) throw new Refusal('tooMany')
}

/** What a search looks in: the pack's name, its characters' names and its tags. */
const searchText = (card: ShareCard, text: ListingText) => [card.packName, ...card.characters.map((who) => who.name), ...text.tags].join(' ').toLowerCase()

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`)

const ORDER = { new: 'l.created_at DESC', top: 'l.score DESC, l.rating_count DESC', downloads: 'l.downloads DESC' } as const

export async function listListings(env: Env, url: URL): Promise<Response> {
  const parsed = ListingQuerySchema.safeParse(Object.fromEntries(url.searchParams))
  if (!parsed.success) throw new Refusal('badRequest')
  const { q, tag, sort, cursor } = parsed.data
  const offset = Math.max(0, Number.parseInt(cursor ?? '0', 10) || 0)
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
  if (!/^[A-Za-z0-9_-]+\.jpg$/.test(key)) throw new Refusal('notFound')
  const cover = await env.COVERS.get(key)
  if (!cover) throw new Refusal('notFound')
  // A cover's key changes with the card, so one fetched is good for ever.
  return new Response(cover.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', etag: cover.httpEtag } })
}

/** What is uploaded with a listing: what the maker says of it, and a card with its cover if there is a new one. */
async function readUpload(request: Request, needCard: boolean): Promise<{ text: ListingText; card?: ShareCard; cover?: Uint8Array }> {
  const length = Number(request.headers.get('content-length') ?? '0')
  if (length > MAX_UPLOAD_BYTES) throw new Refusal('badRequest')
  let form: FormData
  try {
    form = await request.formData()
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
  if (cover.length > MAX_COVER_BYTES || cover.length < 4 || cover[0] !== 0xff || cover[1] !== 0xd8 || cover[2] !== 0xff) throw new Refusal('badCover')
  return { text: { ...text.data, tags: [...new Set(text.data.tags)] }, card: card.data, cover }
}

async function putCover(env: Env, id: string, cover: Uint8Array): Promise<string> {
  const key = `${id}-${(await sha256Hex(cover)).slice(0, 16)}.jpg`
  await env.COVERS.put(key, cover, { httpMetadata: { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000, immutable' } })
  return key
}

export async function createListing(env: Env, request: Request): Promise<Response> {
  const user = await signedIn(env, request)
  await limited(env, user)
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM listings WHERE owner_id = ? AND created_at >= ?').bind(user.id, since).first<{ n: number }>()
  if ((today?.n ?? 0) >= LISTINGS_A_DAY) throw new Refusal('tooMany')
  const { text, card, cover } = await readUpload(request, true)
  const id = randomToken(9)
  const key = await putCover(env, id, cover!)
  const now = new Date().toISOString()
  await env.DB.prepare(
    'INSERT INTO listings (id, owner_id, card, search, url, description, tags, language, cover, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, user.id, JSON.stringify(card), searchText(card!, text), text.url, text.description, `,${text.tags.join(',')},`, text.language, key, now, now)
    .run()
  return json(toListing(await findListing(env, id)), 201)
}

export async function updateListing(env: Env, request: Request, id: string): Promise<Response> {
  const user = await signedIn(env, request)
  await limited(env, user)
  const row = await findListing(env, id)
  if (row.owner_id !== user.id) throw new Refusal('notYours')
  const { text, card, cover } = await readUpload(request, false)
  const kept = card ?? (JSON.parse(row.card) as ShareCard)
  const key = card && cover ? await putCover(env, id, cover) : row.cover
  await env.DB.prepare('UPDATE listings SET card = ?, search = ?, url = ?, description = ?, tags = ?, language = ?, cover = ?, updated_at = ? WHERE id = ?')
    .bind(JSON.stringify(kept), searchText(kept, text), text.url, text.description, `,${text.tags.join(',')},`, text.language, key, new Date().toISOString(), id)
    .run()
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
  return json({ ok: true })
}

export async function rateListing(env: Env, request: Request, id: string): Promise<Response> {
  const user = await signedIn(env, request)
  await limited(env, user)
  const parsed = StarsSchema.safeParse(await bodyJson(request))
  if (!parsed.success) throw new Refusal('badRequest')
  const row = await findListing(env, id)
  if (row.hidden) throw new Refusal('notFound')
  if (row.owner_id === user.id) throw new Refusal('ownListing')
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
  await limited(env, user)
  const parsed = ReportSchema.safeParse(await bodyJson(request))
  if (!parsed.success) throw new Refusal('badRequest')
  const row = await findListing(env, id)
  const already = await env.DB.prepare('SELECT 1 AS yes FROM reports WHERE listing_id = ? AND user_id = ?').bind(id, user.id).first()
  if (already) throw new Refusal('alreadyReported')
  await env.DB.batch([
    env.DB.prepare('INSERT INTO reports (listing_id, user_id, reason, created_at) VALUES (?, ?, ?, ?)').bind(id, user.id, parsed.data.reason, new Date().toISOString()),
    env.DB.prepare('UPDATE listings SET reports = reports + 1, hidden = CASE WHEN reports + 1 >= ? THEN 1 ELSE hidden END WHERE id = ?').bind(REPORTS_TO_HIDE, row.id)
  ])
  return json({ ok: true })
}

export async function countDownload(env: Env, request: Request, id: string): Promise<Response> {
  const address = request.headers.get('cf-connecting-ip') ?? 'unknown'
  // Once an address a while, so that the count is of players and not of clicks.
  if (env.DOWNLOADS && !(await env.DOWNLOADS.limit({ key: `${address}:${id}` })).success) return json({ ok: true })
  await env.DB.prepare('UPDATE listings SET downloads = downloads + 1 WHERE id = ? AND removed = 0').bind(id).run()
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
  const rows = await env.DB.prepare(`${SELECT} WHERE l.removed = 0 AND l.reports > 0 ORDER BY l.hidden DESC, l.reports DESC LIMIT 200`).all<ListingRow>()
  const reasons: Record<string, string[]> = {}
  for (const row of rows.results) {
    const said = await env.DB.prepare('SELECT reason FROM reports WHERE listing_id = ? ORDER BY created_at').bind(row.id).all<{ reason: string }>()
    reasons[row.id] = said.results.map((one) => one.reason)
  }
  return json({ listings: rows.results.map((row) => toListing(row)), reasons })
}

/** Puts a reported listing back up, its reports cleared. */
export async function restore(env: Env, request: Request, id: string): Promise<Response> {
  await admin(env, request)
  const row = await findListing(env, id)
  await env.DB.batch([env.DB.prepare('DELETE FROM reports WHERE listing_id = ?').bind(row.id), env.DB.prepare('UPDATE listings SET hidden = 0, reports = 0 WHERE id = ?').bind(row.id)])
  return json({ ok: true })
}

/** Bans a player: they are signed out, can't sign in again, and what they listed is taken down. */
export async function ban(env: Env, request: Request, userId: string): Promise<Response> {
  await admin(env, request)
  const theirs = await env.DB.prepare(`${SELECT} WHERE l.owner_id = ? AND l.removed = 0`).bind(userId).all<ListingRow>()
  for (const row of theirs.results) await remove(env, row)
  await env.DB.batch([env.DB.prepare('UPDATE users SET banned = 1 WHERE id = ?').bind(userId), env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId)])
  return json({ ok: true })
}
