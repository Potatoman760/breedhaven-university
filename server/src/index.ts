import { finishSignIn, exchangeSignIn, signOut, startSignIn, type Fetch } from './auth'
import type { Env } from './env'
import { Router, refused } from './http'
import * as listings from './listings'

function ipv6Network(ip: string): string {
  const [left, right] = ip.split('::')
  const head = left ? left.split(':') : []
  const tail = right ? right.split(':') : []
  return [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail].slice(0, 4).join(':')
}

/**
 * The community listing's Worker. It keeps what players' character packs are and where their makers put them, and
 * what others thought of them; never a pack. Discord says who someone is.
 */
export function makeRouter(env: Env, fetcher: Fetch = fetch): Router {
  return new Router(async (route, request) => {
    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown'
    // Rotating the device portion of an IPv6 address shouldn't reset a network's allowance.
    const key = ip.includes(':') ? ipv6Network(ip) : ip
    if (!(await env.REQUESTS.limit({ key })).success) return refused('tooMany')
    if (route.startsWith('/auth/') && !(await env.AUTH.limit({ key: route + key })).success) return refused('tooMany')
    if (route === '/v1/listings' && request.method === 'GET' && !(await env.SEARCH.limit({ key })).success) return refused('tooMany')
    // Before the session is looked up, so that a flood of writes never reaches the database.
    if (route.startsWith('/v1/') && request.method !== 'GET' && env.WRITES && !(await env.WRITES.limit({ key })).success) return refused('tooMany')
  })
    .on('GET', '/auth/start', async (request) => startSignIn(env, new URL(request.url)))
    .on('GET', '/auth/callback', async (request) => finishSignIn(env, request, fetcher))
    .on('POST', '/auth/exchange', async (request) => exchangeSignIn(env, request))
    .on('POST', '/auth/signout', async (request) => signOut(env, request))
    .on('GET', '/v1/listings', async (request) => listings.listListings(env, new URL(request.url)))
    .on('POST', '/v1/listings', async (request) => listings.createListing(env, request))
    .on('GET', '/v1/listings/:id', async (request, { id }) => listings.getListing(env, request, id))
    .on('PATCH', '/v1/listings/:id', async (request, { id }) => listings.updateListing(env, request, id))
    .on('DELETE', '/v1/listings/:id', async (request, { id }) => listings.deleteListing(env, request, id))
    .on('PUT', '/v1/listings/:id/rating', async (request, { id }) => listings.rateListing(env, request, id))
    .on('POST', '/v1/listings/:id/report', async (request, { id }) => listings.reportListing(env, request, id))
    .on('POST', '/v1/listings/:id/downloaded', async (request, { id }) => listings.countDownload(env, request, id))
    .on('GET', '/v1/covers/:key', async (_request, { key }) => listings.getCover(env, key))
    .on('GET', '/v1/me', async (request) => listings.me(env, request))
    .on('GET', '/v1/me/listings', async (request) => listings.myListings(env, request))
    .on('GET', '/v1/admin/reported', async (request) => listings.reported(env, request))
    .on('POST', '/v1/admin/listings/:id/restore', async (request, { id }) => listings.restore(env, request, id))
    .on('POST', '/v1/admin/listings/:id/remove', async (request, { id }) => listings.deleteListing(env, request, id))
    .on('POST', '/v1/admin/users/:id/ban', async (request, { id }) => listings.ban(env, request, id))
}

export default {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    const now = Date.now()
    await env.DB.prepare("DELETE FROM cover_usage WHERE created_at < unixepoch('now','-32 days')").run()
    await env.DB.prepare('DELETE FROM actions WHERE rowid IN (SELECT rowid FROM actions WHERE created_at < ? LIMIT 5000)').bind(now - 2 * 24 * 60 * 60 * 1000).run()
    await env.DB.batch(['logins', 'grants', 'sessions'].map((table) =>
      env.DB.prepare(`DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE expires_at < ? LIMIT 5000)`).bind(now)
    ))
  },
  fetch(request: Request, env: Env): Promise<Response> {
    return makeRouter(env).handle(request)
  }
}
