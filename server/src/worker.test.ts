import { describe, expect, it } from 'vitest'
import type { Listing, ListingPage, ReportedPage } from '../../src/shared/community'
import { sha256Hex } from './http'
import { makeRouter } from './index'
import { REPORTS_TO_HIDE } from './listings'
import { testEnv } from './testing'

const BASE = 'https://community.test'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])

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

  /** Signs someone in as the game does: a challenge to the browser, Discord, and the token asked for with the verifier. */
  async function signIn(id: string, name = id): Promise<string> {
    next = { id, name }
    const verifier = `verifier-${id}-${'x'.repeat(40)}`
    const started = await call(`/auth/start?challenge=${await sha256Hex(verifier)}`)
    expect(started.status).toBe(302)
    const state = new URL(started.headers.get('location')!).searchParams.get('state')!
    expect((await (await send('/auth/poll', 'POST', { verifier })).json()) as unknown).toEqual({ pending: true })
    const back = await call(`/auth/callback?code=abc&state=${state}`)
    expect(back.status).toBe(200)
    const polled = (await (await send('/auth/poll', 'POST', { verifier })).json()) as { token: string }
    expect(polled.token).toBeTruthy()
    return polled.token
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
  return { env, call, send, signIn, publish, form, list, text }
}

describe('signing in', () => {
  it('hands the token over once, and only for the verifier', async () => {
    const { signIn, send, call } = server()
    const token = await signIn('ada', 'Ada')
    expect((await send('/auth/poll', 'POST', { verifier: `verifier-ada-${'x'.repeat(40)}` })).status).toBe(404)
    expect((await send('/auth/poll', 'POST', { verifier: `someone-else-${'x'.repeat(40)}` })).status).toBe(404)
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

describe('listing a pack', () => {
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
    const recarded = (await (await call(`/v1/listings/${id}`, { method: 'PATCH', token: ada, body: form({ text, card: card({ packName: 'Mira 2' }), cover: new Uint8Array([...JPEG, 9]) }) })).json()) as Listing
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

describe('reporting', () => {
  it(`takes a listing down after ${REPORTS_TO_HIDE} reports, until an admin puts it back`, async () => {
    const { signIn, publish, send, list, call } = server()
    const ada = await signIn('ada')
    const { id } = (await (await publish(ada)).json()) as Listing
    const first = await signIn('r0')
    await send(`/v1/listings/${id}/report`, 'POST', { reason: 'Not of age' }, first)
    expect((await send(`/v1/listings/${id}/report`, 'POST', { reason: 'Again' }, first)).status).toBe(409)
    for (let i = 1; i < REPORTS_TO_HIDE; i++) await send(`/v1/listings/${id}/report`, 'POST', { reason: `Reason ${i}` }, await signIn(`r${i}`))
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
  it('are counted', async () => {
    const { signIn, publish, call } = server()
    const { id } = (await (await publish(await signIn('ada'))).json()) as Listing
    await call(`/v1/listings/${id}/downloaded`, { method: 'POST' })
    expect(((await (await call(`/v1/listings/${id}`)).json()) as Listing).downloads).toBe(1)
  })
})
