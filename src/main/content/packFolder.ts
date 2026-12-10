import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Where packs are kept: the folder the last pack was saved to or opened from, remembered across runs. Every dialog
 * about packs opens there (making one, importing one, making its card, picking a card to list), so that a pack, its
 * card and the next one are found together. Until there is one, `fallback` (the player's documents).
 */
export class PackFolder {
  /** The card written last, for listing it in Community straight after: only while the game runs. */
  lastCard: string | null = null

  constructor(
    private readonly file: string,
    private readonly fallback: string
  ) {}

  get(): string {
    try {
      const { dir } = JSON.parse(readFileSync(this.file, 'utf8')) as { dir?: unknown }
      if (typeof dir === 'string' && existsSync(dir) && statSync(dir).isDirectory()) return dir
    } catch {
      // Never saved, or not readable: the fallback.
    }
    return this.fallback
  }

  /** Remembers the folder of a pack or card just saved or opened. */
  remember(path: string): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(this.file, JSON.stringify({ dir: dirname(path) }))
    } catch {
      // Not remembered: the next dialog opens where this one did not.
    }
  }
}
