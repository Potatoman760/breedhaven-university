import { SignInExchangeSchema } from '../../src/shared/community'
import type { Env } from './env'
import { Refusal, bodyJson, json, page, randomToken, sha256Hex } from './http'

// The browser brings a short-lived code back to the local game. Only that game has the verifier.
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
  const port = Number(url.searchParams.get('port'))
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return page('Sign-in failed', 'Invalid port.', 400)
  const browser = randomToken(32)
  await env.DB.prepare('INSERT INTO logins (state, challenge, port, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(state + browser), challenge, port, Date.now() + LOGIN_MS).run()
  const discord = new URL('https://discord.com/oauth2/authorize')
  discord.search = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, redirect_uri: callback(env), response_type: 'code', scope: 'identify', state, prompt: 'consent' }).toString()
  return new Response(null, { status: 302, headers: {
    location: discord.toString(), 'cache-control': 'no-store',
    'set-cookie': `__Host-community=${browser}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`
  } })
}

export async function finishSignIn(env: Env, request: Request, fetcher: Fetch): Promise<Response> {
  const url = new URL(request.url)
  const state = url.searchParams.get('state') ?? ''
  const code = url.searchParams.get('code') ?? ''
  const browser = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-community=([\w-]{43})(?:;|$)/)?.[1]
  if (!browser || !/^[\w-]{32}$/.test(state) || !code) return page('Sign-in failed', 'Start again from the game.', 400)
  const login = await env.DB.prepare('DELETE FROM logins WHERE state = ? AND expires_at >= ? RETURNING challenge, port')
    .bind(await sha256Hex(state + browser), Date.now()).first<{ challenge: string; port: number }>()
  if (!login) return page('Sign-in failed', 'That sign-in has run out. Start again from the game.', 400)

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

  const ticket = randomToken(32)
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name').bind(profile.id, name, new Date(now).toISOString()),
    env.DB.prepare('INSERT INTO grants (code_hash, challenge, user_id, expires_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256Hex(ticket), login.challenge, profile.id, now + 60_000)
  ])
  return new Response(null, { status: 302, headers: {
    location: `http://127.0.0.1:${login.port}/${login.challenge}?code=${ticket}`,
    'referrer-policy': 'no-referrer', 'cache-control': 'no-store',
    'set-cookie': '__Host-community=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0'
  } })
}

export async function exchangeSignIn(env: Env, request: Request): Promise<Response> {
  const parsed = SignInExchangeSchema.safeParse(await bodyJson(request))
  if (!parsed.success) throw new Refusal('badRequest')
  const { verifier, code } = parsed.data
  const grant = await env.DB.prepare('DELETE FROM grants WHERE code_hash = ? AND challenge = ? AND expires_at >= ? RETURNING user_id')
    .bind(await sha256Hex(code), await sha256Hex(verifier), Date.now()).first<{ user_id: string }>()
  if (!grant) throw new Refusal('notFound')
  const token = randomToken(32)
  const result = await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) SELECT ?, id, ? FROM users WHERE id = ? AND banned = 0')
    .bind(await sha256Hex(token), Date.now() + SESSION_MS, grant.user_id).run()
  if (!result.meta.changes) throw new Refusal('banned')
  return json({ token })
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
