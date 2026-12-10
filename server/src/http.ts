import type { CommunityError } from '../../src/shared/community'

const STATUS: Record<CommunityError, number> = {
  notSignedIn: 401,
  banned: 403,
  notYours: 403,
  ownListing: 403,
  notFound: 404,
  alreadyReported: 409,
  badCard: 400,
  badCover: 400,
  badRequest: 400,
  tooMany: 429,
  server: 500
}

/** What a handler throws to answer with one of the listing's errors, by name. */
export class Refusal extends Error {
  constructor(readonly code: CommunityError) {
    super(code)
  }
}

export function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
}

export function refused(code: CommunityError): Response {
  return json({ error: code }, STATUS[code])
}

/** A plain page for the browser, where the player signs in: nothing in it comes from them. */
export function page(title: string, text: string, status = 200): Response {
  const body = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{font:18px/1.5 Georgia,serif;background:#2b2118;color:#eadcc0;display:grid;place-items:center;min-height:90vh;margin:0}main{max-width:32em;text-align:center}</style></head><body><main><h1>${title}</h1><p>${text}</p></main></body></html>`
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } })
}

// Chunked uploads have no length header. Stop before handing a body to a buffering parser.
export async function boundedBody(request: Request, limit: number): Promise<Response> {
  if (Number(request.headers.get('content-length')) > limit || !request.body) throw new Refusal('badRequest')
  const reader = request.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      void reader.cancel().catch(() => undefined)
      throw new Refusal('badRequest')
    }
    chunks.push(new Uint8Array(value))
  }
  return new Response(new Blob(chunks), { headers: { 'content-type': request.headers.get('content-type') ?? '' } })
}

/** A request's body as JSON, or a refusal: no bigger than `limit`. */
export async function bodyJson(request: Request, limit = 16 * 1024): Promise<unknown> {
  const text = await (await boundedBody(request, limit)).text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Refusal('badRequest')
  }
}

/** Random bytes, written so that they can go in a URL. */
export function randomToken(bytes: number): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes))
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function sha256Hex(text: string | Uint8Array): Promise<string> {
  const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : new Uint8Array(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

type Handler = (request: Request, params: Record<string, string>) => Promise<Response>

/** A list of routes, each a method and a path with `:name` for a part that is given to the handler. */
export class Router {
  constructor(private readonly guard: (route: string, request: Request) => Promise<Response | undefined>) {}

  private readonly routes: { method: string; parts: string[]; handler: Handler }[] = []

  on(method: string, path: string, handler: Handler): this {
    this.routes.push({ method, parts: path.split('/').filter(Boolean), handler })
    return this
  }

  async handle(request: Request): Promise<Response> {
    const parts = new URL(request.url).pathname.split('/').filter(Boolean)
    let pathMatched = false
    for (const route of this.routes) {
      if (route.parts.length !== parts.length) continue
      const params: Record<string, string> = {}
      const matches = route.parts.every((part, i) => {
        if (part.startsWith(':')) {
          params[part.slice(1)] = parts[i]
          return true
        }
        return part === parts[i]
      })
      if (!matches) continue
      pathMatched = true
      if (route.method !== request.method) continue
      try {
        const denied = await this.guard('/' + route.parts.join('/'), request)
        if (denied) return denied
        for (const key of Object.keys(params)) {
          try { params[key] = decodeURIComponent(params[key]) } catch { return refused('badRequest') }
        }
        return await route.handler(request, params)
      } catch (error) {
        if (error instanceof Refusal) return refused(error.code)
        console.error(error)
        return refused('server')
      }
    }
    return pathMatched ? new Response(null, { status: 405 }) : refused('notFound')
  }
}
