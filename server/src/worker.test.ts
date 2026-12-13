import { describe, expect, it } from 'vitest'
import type { Listing, ListingPage, ReportedPage } from '../../src/shared/community'
import { sha256Hex } from './http'
import { makeRouter } from './index'
import { ACTIVE_LISTINGS, ALLOWANCES, REPORTS_TO_HIDE } from './listings'
import { testEnv } from './testing'
import { localSignIn } from '../../src/main/community/signIn'
import { CommunityClient } from '../../src/main/community/client'

const BASE = 'https://community.test'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 0xff, 0xd9])

const card = (over: Record<string, unknown> = {}) => ({
  format: 1,
  packName: 'Mira',
  packBytes: 1234,
  packSha256: 'b'.repeat(64),
  gameVersion: '0.8.8',
  pictures: 12,
  clips: 3,
  sounds: 0,
  characters: [{ id: 'mira', name: 'Mira Vale', age: 21, role: 'A dreamer', bio: 'She dreams.', traits: ['Dreamy'] }],
  ...over
})

/** A server of its own, with Discord standing in as a fake that knows whoever `as` names. */
function server() {
  const env = testEnv()
  let next = { id: 'someone', name: 'Someone' }
  const discord: typeof fetch = async (input) => {
    const url = String(input)
    if (url.endsWith('/oauth2/token')) return Response.json({ access_token: `token-for-${next.id}` })
    if (url.endsWith('/users/@me')) return Response.json({ id: next.id, username: next.name.toLowerCase(), global_name: next.name })
    return new Response(null, { status: 404 })
  }
  const router = makeRouter(env, discord)
  const call = (path: string, init: RequestInit & { token?: string } = {}) => {
    const { token, ...rest } = init
    return router.handle(new Request(`${BASE}${path}`, { ...rest, headers: { ...(token && { authorization: `Bearer ${token}` }), ...(rest.headers as Record<string, string>) } }))
  }
  const send = (path: string, method: string, body: unknown, token?: string) => call(path, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' }, token })

  async function authorize(id: string, name = id) {
    next = { id, name }
    const verifier = `verifier-${id}-${'x'.repeat(40)}`
    const challenge = await sha256Hex(verifier)
    const started = await call(`/auth/start?port=45821&challenge=${challenge}`)
    expect(started.status).toBe(302)
    const discord = new URL(started.headers.get('location')!)
    expect(discord.searchParams.get('prompt')).toBe('consent')
    const path = `/auth/callback?code=abc&state=${discord.searchParams.get('state')}`
    const headers = { cookie: started.headers.get('set-cookie')!.split(';')[0] }
    expect((await call(path)).status).toBe(400)
    const back = await call(path, { headers })
    expect(back.status).toBe(302)
    expect((await call(path, { headers })).status).toBe(400)
    const local = new URL(back.headers.get('location')!)
    expect(local.origin + local.pathname).toBe(`http://127.0.0.1:45821/${challenge}`)
    return { verifier, code: local.searchParams.get('code')! }
  }

  async function signIn(id: string, name = id): Promise<string> {
    const reply = await send('/auth/exchange', 'POST', await authorize(id, name))
    expect(reply.status).toBe(200)
    return ((await reply.json()) as { token: string }).token
  }

  const form = (parts: { card?: unknown; cover?: Uint8Array; text: unknown }) => {
    const body = new FormData()
    body.set('text', JSON.stringify(parts.text))
    if (parts.card) body.set('card', JSON.stringify(parts.card))
    if (parts.cover) body.set('cover', new Blob([new Uint8Array(parts.cover)], { type: 'image/jpeg' }), 'cover.jpg')
    return body
  }
  const text = { url: 'https://files.example.com/mira.zip', description: 'Mira, who dreams.', tags: ['Dreamer', 'student'] }
  async function publish(token: string, over: { card?: unknown; cover?: Uint8Array; text?: unknown } = {}) {
    return call('/v1/listings', { method: 'POST', token, body: form({ card: card(), cover: JPEG, text, ...over }) })
  }
  const list = async (query = '') => (await (await call(`/v1/listings${query}`)).json()) as ListingPage
  return { env, call, send, authorize, signIn, publish, form, list, text }
}

describe('signing in', () => {
  it('delivers the one-time code to a live game listener on loopback', async () => {
    const { call } = server()
    const client = new CommunityClient(BASE, () => '', async (url, init) => call(String(url).slice(BASE.length), init))
    const token = await localSignIn(client, async (url) => {
      const start = await call(url.slice(BASE.length))
      const state = new URL(start.headers.get('location')!).searchParams.get('state')
      const headers = { cookie: start.headers.get('set-cookie')!.split(';')[0] }
      const back = await call(`/auth/callback?code=mock&state=${state}`, { headers })
      const destination = new URL(back.headers.get('location')!)
      expect(destination.hostname).toBe('127.0.0.1')
      expect((await fetch(destination.origin + '/wrong')).status).toBe(404)
      expect((await fetch(destination)).status).toBe(200)
    }, AbortSignal.timeout(4000))
    expect((await call('/v1/me', { token })).status).toBe(200)
  })

  it('hands the token over once, and only for the verifier', async () => {
    const { authorize, send, call } = server()
    const grant = await authorize('ada', 'Ada')
    expect((await send('/auth/poll', 'POST', { verifier: grant.verifier })).status).toBe(404)
    expect((await send('/auth/exchange', 'POST', { verifier: grant.verifier })).status).toBe(400)
    expect((await send('/auth/exchange', 'POST', { ...grant, verifier: 'x'.repeat(40) })).status).toBe(404)
    const responses = await Promise.all([1, 2].map(() => send('/auth/exchange', 'POST', grant)))
    expect(responses.map(r => r.status).sort()).toEqual([200, 404])
    const { token } = await responses.find(r => r.ok)!.json() as { token: string }
    expect(await (await call('/v1/me', { token })).json()).toEqual({ id: 'ada', name: 'Ada', admin: false })
  })

  it('knows no one without a token, or after signing out', async () => {
    const { signIn, call } = server()
    expect((await call('/v1/me')).status).toBe(401)
    const token = await signIn('ada')
    await call('/auth/signout', { method: 'POST', token })
    expect((await call('/v1/me', { token })).status).toBe(401)
  })

  it('refuses a sign-in started anywhere but the game', async () => {
    const { call } = server()
    expect((await call('/auth/start?challenge=nope')).status).toBe(400)
    expect((await call('/auth/callback?code=abc&state=made-up')).status).toBe(400)
  })
})

describe('abuse limits', () => {
  it('stops anonymous requests before any database access', async () => {
    const { env, call } = server()
    env.DB.prepare = () => { throw new Error('unexpected database access') }
    env.AUTH = env.SEARCH = { limit: async () => ({ success: false }) }
    expect((await call(`/auth/start?port=45678&challenge=${'a'.repeat(64)}`)).status).toBe(429)
    expect((await call('/v1/listings?q=test')).status).toBe(429)
    env.REQUESTS = env.AUTH
    expect((await call('/v1/listings/abc')).status).toBe(429)
  })

  it('reserves ten simultaneous listings at most', async () => {
    const { env, publish, signIn } = server()
    const token = await signIn('ada')
    const replies = await Promise.all(Array.from({ length: 15 }, () => publish(token)))
    expect(replies.filter(r => r.status === 201)).toHaveLength(10)
    expect(replies.filter(r => r.status === 429)).toHaveLength(5)
    expect(env.COVERS.keys()).toHaveLength(10)
  })

  it('shares the daily cover allowance with replacements but allows text edits', async () => {
    const { publish, signIn, call, form, text } = server()
    const token = await signIn('ada')
    const { id } = await (await publish(token)).json() as Listing
    const edit = (parts: { cover?: Uint8Array; card?: unknown }) =>
      call(`/v1/listings/${id}`, { method: 'PATCH', token, body: form({ text, ...parts }) })
    for (let n = 1; n < 10; n++) expect((await edit({ cover: JPEG, card: card() })).status).toBe(200)
    expect((await edit({ cover: JPEG, card: card() })).status).toBe(429)
    expect((await edit({})).status).toBe(200)
  })

  it('rejects invalid images and stores only processed bytes within a shared budget', async () => {
    const { env, publish, signIn, call } = server()
    const ada = await signIn('ada')
    const bo = await signIn('bo')
    env.COVER_LIMIT = '1'
    expect((await publish(ada, { cover: JPEG.slice(0, 4) })).status).toBe(400)
    const info = env.IMAGES.info
    env.IMAGES.info = async () => ({ format: 'image/jpeg', width: 3000, height: 448 })
    expect((await publish(ada)).status).toBe(400)
    env.IMAGES.info = info
    let transformations = 0
    env.IMAGES.input = () => ({ output: async () => {
      transformations++
      return { response: () => new Response('processed', { headers: { 'content-type': 'image/jpeg' } }) }
    } })
    const replies = await Promise.all([publish(ada), publish(bo)])
    expect(replies.map(r => r.status).sort()).toEqual([201, 429])
    expect(transformations).toBe(1)
    expect(await (await call('/v1/covers/' + env.COVERS.keys()[0])).text()).toBe('processed')
  })
})

describe('listing a pack', () => {
  it('preserves both sire choices in the public card and keeps male characters in the NPC role', async () => {
    const { signIn, publish, list } = server()
    const token = await signIn('author')
    const characters = [false, true].map((sire, i) => ({ id: 'man-' + i, name: 'Friend', age: 23, kind: 'npc', male: { sire } }))
    expect((await publish(token, { card: card({ characters }) })).status).toBe(201)
    expect((await list()).listings[0].card.characters).toMatchObject(characters)
    expect((await publish(token, { card: card({ characters: [{ ...characters[0], kind: 'student' }] }) })).status).toBe(400)
  })

  it('puts it up with its card, cover and what its maker says, for anyone to find', async () => {
    const { signIn, publish, list, call, env } = server()
    const token = await signIn('ada', 'Ada')
    const made = await publish(token)
    expect(made.status).toBe(201)
    const listing = (await made.json()) as Listing
    expect(listing).toMatchObject({ owner: { id: 'ada', name: 'Ada' }, tags: ['dreamer', 'student'], rating: { average: 0, count: 0 }, downloads: 0, hidden: false })
    expect(listing.card.characters[0].name).toBe('Mira Vale')
    expect(env.COVERS.keys()).toEqual([listing.cover])
    const cover = await call(`/v1/covers/${listing.cover}`)
    expect(cover.headers.get('content-type')).toBe('image/jpeg')
    expect(new Uint8Array(await cover.arrayBuffer())).toEqual(JPEG)

    expect((await list()).listings.map((one) => one.id)).toEqual([listing.id])
    expect((await list('?q=vale')).listings).toHaveLength(1)
    expect((await list('?q=nobody')).listings).toHaveLength(0)
    expect((await list('?tag=dreamer')).listings).toHaveLength(1)
    expect((await list('?tag=dream')).listings).toHaveLength(0)
  })

  it('takes nothing from someone not signed in', async () => {
    const { call, form, text } = server()
    expect((await call('/v1/listings', { method: 'POST', body: form({ card: card(), cover: JPEG, text }) })).status).toBe(401)
  })

  it('refuses a card with a character under 18, a cover that is not a JPEG, and a link off the web', async () => {
    const { signIn, publish, text } = server()
    const token = await signIn('ada')
    expect((await publish(token, { card: card({ characters: [{ id: 'mira', name: 'Mira', age: 17 }] }) })).status).toBe(400)
    expect(((await (await publish(token, { cover: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) })).json()) as { error: string }).error).toBe('badCover')
    expect((await publish(token, { text: { ...text, url: 'http://192.168.1.2/mira.zip' } })).status).toBe(400)
  })

  it('is changed and taken down only by its maker', async () => {
    const { signIn, publish, call, form, text, list, env } = server()
    const ada = await signIn('ada')
    const bo = await signIn('bo')
    const { id, cover } = (await (await publish(ada)).json()) as Listing
    expect((await call(`/v1/listings/${id}`, { method: 'PATCH', token: bo, body: form({ text }) })).status).toBe(403)
    const changed = await call(`/v1/listings/${id}`, { method: 'PATCH', token: ada, body: form({ text: { ...text, description: 'New words.' } }) })
    expect(((await changed.json()) as Listing).description).toBe('New words.')
    // A new card brings a new cover, and the old one goes.
    const recarded = (await (await call(`/v1/listings/${id}`, { method: 'PATCH', token: ada, body: form({ text, card: card({ packName: 'Mira 2' }), cover: new Uint8Array([...JPEG]) }) })).json()) as Listing
    expect(recarded.card.packName).toBe('Mira 2')
    expect(env.COVERS.keys()).toEqual([recarded.cover])
    expect(recarded.cover).not.toBe(cover)

    expect((await call(`/v1/listings/${id}`, { method: 'DELETE', token: bo })).status).toBe(403)
    expect((await call(`/v1/listings/${id}`, { method: 'DELETE', token: ada })).status).toBe(200)
    expect((await list()).listings).toEqual([])
    expect((await call(`/v1/listings/${id}`)).status).toBe(404)
  })
})

describe('rating', () => {
  it('is one rating a player, changeable, and never of one’s own', async () => {
    const { signIn, publish, send, call } = server()
    const ada = await signIn('ada')
    const bo = await signIn('bo')
    const cy = await signIn('cy')
    const { id } = (await (await publish(ada)).json()) as Listing
    expect(((await (await send(`/v1/listings/${id}/rating`, 'PUT', { stars: 5 }, ada)).json()) as { error: string }).error).toBe('ownListing')
    await send(`/v1/listings/${id}/rating`, 'PUT', { stars: 5 }, bo)
    await send(`/v1/listings/${id}/rating`, 'PUT', { stars: 2 }, bo)
    const rated = await (await send(`/v1/listings/${id}/rating`, 'PUT', { stars: 4 }, cy)).json()
    expect(rated).toEqual({ rating: { average: 3, count: 2 }, myStars: 4 })
    expect(((await (await call(`/v1/listings/${id}`, { token: bo })).json()) as Listing).myStars).toBe(2)
    expect((await send(`/v1/listings/${id}/rating`, 'PUT', { stars: 6 }, cy)).status).toBe(400)
  })

  it('puts the well loved above the once rated', async () => {
    const { signIn, publish, send, list } = server()
    const ada = await signIn('ada')
    const once = ((await (await publish(ada, { card: card({ packName: 'Once' }) })).json()) as Listing).id
    const loved = ((await (await publish(ada, { card: card({ packName: 'Loved' }) })).json()) as Listing).id
    await send(`/v1/listings/${once}/rating`, 'PUT', { stars: 5 }, await signIn('fan'))
    for (const who of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']) await send(`/v1/listings/${loved}/rating`, 'PUT', { stars: 5 }, await signIn(who))
    expect((await list('?sort=top')).listings.map((one) => one.id)).toEqual([loved, once])
  })
})

/** A Discord id made in 2020, as an established account's is. */
const veteran = (n: number) => String((BigInt(Date.UTC(2020, 0, 1) - 1420070400000) << BigInt(22)) + BigInt(n))

/** Players who joined the community long ago, with Discord accounts as old. */
async function established(env: ReturnType<typeof server>['env'], signIn: (id: string) => Promise<string>, count: number, from = 0): Promise<string[]> {
  const tokens: string[] = []
  for (let n = from; n < from + count; n++) tokens.push(await signIn(veteran(n)))
  await env.DB.prepare("UPDATE users SET created_at = '2020-01-01T00:00:00.000Z'").run()
  return tokens
}

describe('reporting', () => {
  it(`takes a listing down after ${REPORTS_TO_HIDE} reports, until an admin puts it back`, async () => {
    const { env, signIn, publish, send, list, call } = server()
    const ada = await signIn('ada')
    const { id } = (await (await publish(ada)).json()) as Listing
    const reporters = await established(env, signIn, REPORTS_TO_HIDE)
    await send(`/v1/listings/${id}/report`, 'POST', { reason: 'Not of age' }, reporters[0])
    expect((await send(`/v1/listings/${id}/report`, 'POST', { reason: 'Again' }, reporters[0])).status).toBe(409)
    for (let i = 1; i < REPORTS_TO_HIDE; i++) await send(`/v1/listings/${id}/report`, 'POST', { reason: `Reason ${i}` }, reporters[i])
    expect((await list()).listings).toEqual([])
    expect((await call(`/v1/listings/${id}`)).status).toBe(404)
    // Its maker still sees it.
    expect(((await (await call(`/v1/listings/${id}`, { token: ada })).json()) as Listing).hidden).toBe(true)

    const admin = await signIn('admin', 'Admin')
    expect((await call('/v1/admin/reported', { token: ada })).status).toBe(403)
    const reported = (await (await call('/v1/admin/reported', { token: admin })).json()) as ReportedPage
    expect(reported.listings.map((one) => one.id)).toEqual([id])
    expect(reported.reasons[id]).toHaveLength(REPORTS_TO_HIDE)
    await call(`/v1/admin/listings/${id}/restore`, { method: 'POST', token: admin })
    expect((await list()).listings.map((one) => one.id)).toEqual([id])
    expect(await env.DB.prepare("SELECT action, target FROM moderation_log").all()).toMatchObject({ results: [{ action: 'restore', target: id }] })
  })

  it('lets no handful of new accounts take a listing down, nor anyone report their own', async () => {
    const { env, signIn, publish, send, list } = server()
    const ada = await signIn('ada')
    const { id } = (await (await publish(ada)).json()) as Listing
    expect(((await (await send(`/v1/listings/${id}/report`, 'POST', { reason: 'Mine' }, ada)).json()) as { error: string }).error).toBe('ownListing')
    for (let i = 0; i < REPORTS_TO_HIDE + 2; i++) expect((await send(`/v1/listings/${id}/report`, 'POST', { reason: 'Fresh' }, await signIn(`fresh${i}`))).status).toBe(200)
    expect((await list()).listings.map((one) => one.id)).toEqual([id])
    // Old Discord accounts that only just joined count for nothing yet either.
    for (let i = 0; i < REPORTS_TO_HIDE; i++) await send(`/v1/listings/${id}/report`, 'POST', { reason: 'New here' }, await signIn(veteran(100 + i)))
    expect((await list()).listings.map((one) => one.id)).toEqual([id])
    expect(await env.DB.prepare('SELECT reports, credible_reports FROM listings WHERE id = ?').bind(id).first()).toEqual({ reports: 2 * REPORTS_TO_HIDE + 2, credible_reports: 0 })
  })

  it('stops counting reporters whose reports keep being dismissed', async () => {
    const { env, signIn, publish, send, call, list } = server()
    const ada = await signIn('ada')
    const admin = await signIn('admin')
    const reporters = await established(env, signIn, REPORTS_TO_HIDE)
    for (let round = 0; round < 3; round++) {
      const { id } = (await (await publish(ada, { card: card({ packName: `Round ${round}` }) })).json()) as Listing
      for (const token of reporters) await send(`/v1/listings/${id}/report`, 'POST', { reason: 'Bad' }, token)
      expect((await list()).listings.map((one) => one.id)).not.toContain(id)
      await call(`/v1/admin/listings/${id}/restore`, { method: 'POST', token: admin })
    }
    const { id } = (await (await publish(ada, { card: card({ packName: 'Last' }) })).json()) as Listing
    for (const token of reporters) await send(`/v1/listings/${id}/report`, 'POST', { reason: 'Bad' }, token)
    expect((await list()).listings.map((one) => one.id)).toContain(id)
  })

  it(`takes ${ALLOWANCES.report} reports a day from one account`, async () => {
    const { signIn, publish, send } = server()
    const ada = await signIn('ada')
    const bo = await signIn('bo')
    const replies = []
    for (let n = 0; n <= ALLOWANCES.report; n++) {
      const { id } = (await (await publish(ada, { card: card({ packName: `P${n}` }) })).json()) as Listing
      replies.push((await send(`/v1/listings/${id}/report`, 'POST', { reason: 'Bad' }, bo)).status)
    }
    expect(replies.filter((status) => status === 200)).toHaveLength(ALLOWANCES.report)
    expect(replies.at(-1)).toBe(429)
  })

  it('lists every reported listing with its reasons in one query', async () => {
    const { env, signIn, publish, send, call } = server()
    const ada = await signIn('ada')
    const bo = await signIn('bo')
    const admin = await signIn('admin')
    for (let n = 0; n < 3; n++) {
      const { id } = (await (await publish(ada, { card: card({ packName: `P${n}` }) })).json()) as Listing
      await send(`/v1/listings/${id}/report`, 'POST', { reason: `Reason ${n}` }, bo)
    }
    const prepare = env.DB.prepare
    let queries = 0
    env.DB.prepare = (sql) => (queries++, prepare(sql))
    const reported = (await (await call('/v1/admin/reported', { token: admin })).json()) as ReportedPage
    expect(Object.values(reported.reasons).flat().sort()).toEqual(['Reason 0', 'Reason 1', 'Reason 2'])
    // The session, the listings, and their reasons.
    expect(queries).toBe(3)
  })

  it('lets an admin ban a player: signed out, kept out, and what they listed taken down', async () => {
    const { signIn, publish, call, list } = server()
    const ada = await signIn('ada')
    await publish(ada)
    const admin = await signIn('admin')
    await call('/v1/admin/users/ada/ban', { method: 'POST', token: admin })
    expect((await list()).listings).toEqual([])
    expect((await call('/v1/me', { token: ada })).status).toBe(401)
  })
})

describe('downloads', () => {
  it('are counted once per signed-in player, never for its maker or a listing that is not there', async () => {
    const { env, signIn, publish, call } = server()
    const ada = await signIn('ada')
    const bo = await signIn('bo')
    const { id } = (await (await publish(ada)).json()) as Listing
    const downloaded = (token?: string, listing = id) => call(`/v1/listings/${listing}/downloaded`, { method: 'POST', token })
    expect((await downloaded()).status).toBe(401)
    await downloaded(ada)
    await downloaded(bo)
    await downloaded(bo)
    await downloaded(bo, 'nothing-here')
    expect(((await (await call(`/v1/listings/${id}`)).json()) as Listing).downloads).toBe(1)
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM downloads').first()).toEqual({ n: 1 })
  })
})

describe('daily allowances', () => {
  it(`take ${ALLOWANCES.rate} ratings a day from one account, changes included`, async () => {
    const { signIn, publish, send } = server()
    const { id } = (await (await publish(await signIn('ada'))).json()) as Listing
    const bo = await signIn('bo')
    const replies = []
    for (let n = 0; n <= ALLOWANCES.rate; n++) replies.push((await send(`/v1/listings/${id}/rating`, 'PUT', { stars: (n % 5) + 1 }, bo)).status)
    expect(replies.filter((status) => status === 200)).toHaveLength(ALLOWANCES.rate)
    expect(replies.at(-1)).toBe(429)
  })

  it(`keep ${ACTIVE_LISTINGS} listings up at most`, async () => {
    const { env, signIn, publish } = server()
    const ada = await signIn('ada')
    const day = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
    for (let n = 0; n < ACTIVE_LISTINGS; n++) {
      expect((await publish(ada, { card: card({ packName: `P${n}` }) })).status).toBe(201)
      // Each made two days ago, so that only the cap on listings up at once applies.
      await env.DB.prepare('UPDATE listings SET created_at = ?').bind(day).run()
      await env.DB.prepare('DELETE FROM cover_usage').run()
    }
    expect((await publish(ada)).status).toBe(429)
  })

  it('stop a flood of writes before the session is looked up', async () => {
    const { env, call } = server()
    env.WRITES = { limit: async () => ({ success: false }) }
    env.DB.prepare = () => { throw new Error('unexpected database access') }
    expect((await call('/v1/listings/abc/rating', { method: 'PUT', token: 'anything' })).status).toBe(429)
  })
})
