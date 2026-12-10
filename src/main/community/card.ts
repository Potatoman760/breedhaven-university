import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, renameSync, rmSync } from 'node:fs'
import { extname } from 'node:path'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { ZipFile } from 'yazl'
import { CARD_COVER, CARD_JSON, CARD_SUFFIX, MAX_CARD_BYTES, MAX_COVER_BYTES, ShareCardSchema, type ShareCard } from '../../shared/community'
import { t } from '../../shared/i18n'
import type { PackManifest } from '../../shared/packs'
import { coverSource } from '../../shared/shareCard'
import type { CardFace } from '../../shared/types'
import { readZipEntry } from '../content/packs'

/** Where a pack's card goes: beside it, by the same name. */
export function cardPath(packPath: string): string {
  return `${packPath.replace(/\.zip$/i, '')}${CARD_SUFFIX}`
}

/** A file's size and sha256, read once. */
export async function fileFacts(path: string): Promise<{ bytes: number; sha256: string }> {
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of createReadStream(path)) {
    bytes += (chunk as Buffer).length
    hash.update(chunk as Buffer)
  }
  return { bytes, sha256: hash.digest('hex') }
}

/** Whether some bytes are a JPEG, as a cover has to be: they start FF D8 FF. */
export const isJpeg = (bytes: Uint8Array): boolean => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff

/** Writes a card's zip: the card and its cover. Written to one side and moved into place, as a pack is. */
export async function writeCard(target: string, card: ShareCard, cover: Uint8Array): Promise<void> {
  if (!isJpeg(cover) || cover.length > MAX_COVER_BYTES) throw new Error(t('editor.packs.badCover'))
  const zip = new ZipFile()
  zip.on('error', (error: Error) => (zip.outputStream as Readable).destroy(error))
  zip.addBuffer(Buffer.from(`${JSON.stringify(ShareCardSchema.parse(card), null, 2)}\n`), CARD_JSON)
  zip.addBuffer(Buffer.from(cover), CARD_COVER, { compress: false })
  zip.end()
  const part = `${target}.part`
  try {
    await pipeline(zip.outputStream, createWriteStream(part))
    renameSync(part, target)
  } catch (error) {
    rmSync(part, { force: true })
    throw error
  }
}

const PICTURE_TYPES: Record<string, string> = { '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif' }
// The biggest sprite read to cut a cover from.
const MAX_SPRITE_BYTES = 64 * 1024 * 1024

/**
 * What a pack's cover is cut from, out of its zip: the first whole character's neutral sprite, with her name and where
 * her face is. The cutting is the window's: a canvas reads every kind of picture a pack holds. Nothing for a pack with
 * no whole character; no picture for one whose sprite is not a picture or is missing.
 */
export async function cardFace(packFile: string, manifest: PackManifest): Promise<CardFace | undefined> {
  const source = coverSource(manifest)
  if (!source) return undefined
  const type = source.picture && PICTURE_TYPES[extname(source.picture).toLowerCase()]
  const picture = source.picture && type ? await readZipEntry(packFile, source.picture, MAX_SPRITE_BYTES) : undefined
  return { name: source.name, faceY: source.faceY, ...(picture && type && { picture: new Uint8Array(picture), type }) }
}

/** Reads a card's zip back, and checks it is one: a card that parses and a JPEG cover, both of a sensible size. */
export async function readCard(path: string): Promise<{ card: ShareCard; cover: Buffer }> {
  let json: Buffer | undefined
  let cover: Buffer | undefined
  try {
    json = await readZipEntry(path, CARD_JSON, MAX_CARD_BYTES)
    cover = await readZipEntry(path, CARD_COVER, MAX_COVER_BYTES)
  } catch {
    throw new Error(t('editor.packs.notACard'))
  }
  if (!json || !cover || !isJpeg(cover)) throw new Error(t('editor.packs.notACard'))
  let raw: unknown
  try {
    raw = JSON.parse(json.toString('utf8'))
  } catch {
    throw new Error(t('editor.packs.notACard'))
  }
  const parsed = ShareCardSchema.safeParse(raw)
  if (!parsed.success) throw new Error(t('editor.packs.notACard'))
  return { card: parsed.data, cover }
}
