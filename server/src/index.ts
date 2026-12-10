import { finishSignIn, pollSignIn, signOut, startSignIn, type Fetch } from './auth'
import type { Env } from './env'
import { Router } from './http'
import * as listings from './listings'

/**
 * The community listing's Worker. It keeps what players' character packs are and where their makers put them, and
 * what others thought of them; never a pack. Discord says who someone is.
 */
export function makeRouter(env: Env, fetcher: Fetch = fetch): Router {
  return new Router()
    .on('GET', '/auth/start', async (request) => startSignIn(env, new URL(request.url)))
    .on('GET', '/auth/callback', async (request) => finishSignIn(env, new URL(request.url), fetcher))
    .on('POST', '/auth/poll', async (request) => pollSignIn(env, request))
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
  fetch(request: Request, env: Env): Promise<Response> {
    return makeRouter(env).handle(request)
  }
}
