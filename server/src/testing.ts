import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { D1Database, D1PreparedStatement, D1Result, Env, R2Bucket } from './env'

/** D1 as the tests have it: SQLite in memory, through Node's own, with the migrations applied. */
export function memoryD1(): D1Database {
  const db = new DatabaseSync(':memory:')
  const migrations = join(import.meta.dirname, '..', 'migrations')
  for (const file of readdirSync(migrations).sort()) db.exec(readFileSync(join(migrations, file), 'utf8'))
  type Value = string | number | null
  const statement = (sql: string, values: Value[]): D1PreparedStatement => ({
    bind: (...more: unknown[]) => statement(sql, more as Value[]),
    first: async <T>() => {
      const row = db.prepare(sql).get(...values)
      return (row ? { ...row } : null) as T | null
    },
    all: async <T>() => ({ results: db.prepare(sql).all(...values).map((row) => ({ ...row })) as T[], meta: { changes: 0 } }),
    run: async () => ({ results: [], meta: { changes: Number(db.prepare(sql).run(...values).changes) } })
  })
  return {
    prepare: (sql) => statement(sql, []),
    batch: async (statements) => {
      // As D1 runs a batch: all of it, or none.
      db.exec('BEGIN')
      try {
        const results: D1Result<unknown>[] = []
        for (const one of statements) results.push(await one.run())
        db.exec('COMMIT')
        return results
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }
  }
}

/** R2 as the tests have it: a map. */
export function memoryR2(): R2Bucket & { keys(): string[] } {
  const objects = new Map<string, Uint8Array>()
  return {
    get: async (key) => {
      const bytes = objects.get(key)
      return bytes ? { body: new Blob([new Uint8Array(bytes)]).stream(), httpEtag: `"${key}"` } : null
    },
    put: async (key, value) => {
      objects.set(key, new Uint8Array(value))
    },
    delete: async (key) => {
      objects.delete(key)
    },
    keys: () => [...objects.keys()]
  }
}

export function testEnv(): Env & { COVERS: ReturnType<typeof memoryR2> } {
  return {
    REQUESTS: { limit: async () => ({ success: true }) },
    SEARCH: { limit: async () => ({ success: true }) },
    AUTH: { limit: async () => ({ success: true }) },
    COVER_LIMIT: '1000',
    IMAGES: {
      info: async () => ({ format: 'image/jpeg', width: 384, height: 448 }),
      input: (stream) => ({ output: async () => ({ response: () => new Response(stream, { headers: { 'content-type': 'image/jpeg' } }) }) })
    },
    DB: memoryD1(),
    COVERS: memoryR2(),
    PUBLIC_URL: 'https://community.test',
    DISCORD_CLIENT_ID: 'client',
    DISCORD_CLIENT_SECRET: 'secret',
    ADMIN_IDS: 'admin'
  }
}
