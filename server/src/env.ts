/**
 * What the Worker is given by Cloudflare, as far as it uses it. Written out here rather than taken from Cloudflare's
 * types, so that the game's own type-check and tests can read the server too; the tests hand it a stand-in for each.
 */

export interface D1Result<T> {
  results: T[]
  meta: { changes: number }
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run(): Promise<D1Result<unknown>>
}

export interface D1Database {
  prepare(sql: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<D1Result<unknown>[]>
}

export interface R2ObjectBody {
  body: ReadableStream
  httpEtag: string
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>
  put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string; cacheControl?: string } }): Promise<unknown>
  delete(key: string): Promise<void>
}

/** Cloudflare's rate-limiting binding. */
export interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface Env {
  REQUESTS: RateLimit
  AUTH: RateLimit
  SEARCH: RateLimit
  COVER_LIMIT: string
  IMAGES: {
    info(stream: ReadableStream): Promise<{ format: string; width?: number; height?: number }>
    input(stream: ReadableStream): {
      output(options: { format: 'image/jpeg'; quality: number }): Promise<{ response(): Response }>
    }
  }
  DB: D1Database
  COVERS: R2Bucket
  /** Where the Worker is reached, for Discord to send the player back to: `https://community.example.com`. */
  PUBLIC_URL: string
  DISCORD_CLIENT_ID: string
  DISCORD_CLIENT_SECRET: string
  /** Discord ids of the admins, between commas. */
  ADMIN_IDS?: string
  /** Every write, by address, before anything is looked up. Left out, only the general limit applies. */
  WRITES?: RateLimit
}
