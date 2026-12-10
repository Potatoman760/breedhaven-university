import { SignInPollSchema } from '../../src/shared/community'
import type { Env } from './env'
import { Refusal, bodyJson, json, page, randomToken, sha256Hex } from './http'

/**
 * Signing in with Discord, for a game with no address of its own to be sent back to. The game makes a secret (the
 * verifier) and opens the browser at `/auth/start` with its hash (the challenge). Discord sends the player back here,
 * where a session is made and parked against the challenge; the game, asking with the verifier, takes the token once.
 * Only someone holding the verifier can, so a token is never handed to the browser or to whoever saw the link.
 */

const LOGIN_MS = 10 * 60 * 1000
const SESSION_MS = 90 * 24 * 60 * 60 * 1000

export interface User {
  id: string
  name: string
  admin: boolean
}

export type Fetch = typeof fetch

const callback = (env: Env) => `${env.PUBLIC_URL.replace(/\/$/, '')}/auth/callback`

export async function startSignIn(env: Env, url: URL): Promise<Response> {
  const challenge = url.searchParams.get('challenge') ?? ''
  if (!/^[0-9a-f]{64}$/.test(challenge)) return page('Sign-in failed', 'Start signing in from the game.', 400)
  const state = randomToken(24)
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM logins WHERE expires_at < ?').bind(now),
    env.DB.prepare('INSERT OR REPLACE INTO logins (challenge, state, token, expires_at) VALUES (?, ?, NULL, ?)').bind(challenge, state, now + LOGIN_MS)
  ])
  const discord = new URL('https://discord.com/oauth2/authorize')
  discord.search = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, redirect_uri: callback(env), response_type: 'code', scope: 'identify', state, prompt: 'none' }).toString()
  return Response.redirect(discord.toString(), 302)
}

export async function finishSignIn(env: Env, url: URL, fetcher: Fetch): Promise<Response> {
  const state = url.searchParams.get('state') ?? ''
  const code = url.searchParams.get('code') ?? ''
  const login = await env.DB.prepare('SELECT challenge FROM logins WHERE state = ? AND expires_at >= ?').bind(state, Date.now()).first<{ challenge: string }>()
  if (!login || !code) return page('Sign-in failed', 'That sign-in has run out. Start again from the game.', 400)

  const exchanged = await fetcher('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: callback(env) })
  })
  const grant = exchanged.ok ? ((await exchanged.json()) as { access_token?: string }) : {}
  if (!grant.access_token) return page('Sign-in failed', 'Discord did not let you in. Start again from the game.', 502)
  const me = await fetcher('https://discord.com/api/users/@me', { headers: { authorization: `Bearer ${grant.access_token}` } })
  const profile = me.ok ? ((await me.json()) as { id?: string; username?: string; global_name?: string | null }) : {}
  if (!profile.id) return page('Sign-in failed', 'Discord did not say who you are. Start again from the game.', 502)

  const name = (profile.global_name || profile.username || 'Player').slice(0, 40)
  const existing = await env.DB.prepare('SELECT banned FROM users WHERE id = ?').bind(profile.id).first<{ banned: number }>()
  if (existing?.banned) return page('Sign-in refused', 'This account may no longer use the community listing.', 403)

  const token = randomToken(32)
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name').bind(profile.id, name, new Date(now).toISOString()),
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256Hex(token), profile.id, now + SESSION_MS),
    env.DB.prepare('UPDATE logins SET token = ? WHERE challenge = ?').bind(token, login.challenge)
  ])
  return page('Signed in', `Signed in as ${escapeHtml(name)}. You can close this page and go back to the game.`)
}

/** The game asking whether its sign-in is done: the token, once, to whoever has the verifier. */
export async function pollSignIn(env: Env, request: Request): Promise<Response> {
  const parsed = SignInPollSchema.safeParse(await bodyJson(request))
  if (!parsed.success) throw new Refusal('badRequest')
  const challenge = await sha256Hex(parsed.data.verifier)
  const login = await env.DB.prepare('SELECT token FROM logins WHERE challenge = ? AND expires_at >= ?').bind(challenge, Date.now()).first<{ token: string | null }>()
  if (!login) throw new Refusal('notFound')
  if (!login.token) return json({ pending: true })
  await env.DB.prepare('DELETE FROM logins WHERE challenge = ?').bind(challenge).run()
  return json({ token: login.token })
}

export async function signOut(env: Env, request: Request): Promise<Response> {
  const token = bearer(request)
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run()
  return json({ ok: true })
}

const bearer = (request: Request): string | undefined => request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]

/** Who is asking, if anyone is signed in. A banned player is no one. */
export async function whoIs(env: Env, request: Request): Promise<User | undefined> {
  const token = bearer(request)
  if (!token) return undefined
  const row = await env.DB.prepare('SELECT u.id, u.name, u.banned FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at >= ?')
    .bind(await sha256Hex(token), Date.now())
    .first<{ id: string; name: string; banned: number }>()
  if (!row || row.banned) return undefined
  return { id: row.id, name: row.name, admin: admins(env).includes(row.id) }
}

/** Who is asking; a refusal for no one. */
export async function signedIn(env: Env, request: Request): Promise<User> {
  const user = await whoIs(env, request)
  if (!user) throw new Refusal('notSignedIn')
  return user
}

const admins = (env: Env): string[] =>
  (env.ADMIN_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
}
