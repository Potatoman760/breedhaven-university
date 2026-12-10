import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADDON_PREFIX } from '../../shared/editor'
import { packManifest } from '../../shared/packs'
import { cardFromManifest, listable } from '../../shared/shareCard'
import { loadWithAddons, saveLoveInterest, saveTrait } from '../content/addons'
import { readPackManifest, writePack } from '../content/packs'
import { cardFace, cardPath, fileFacts, readCard, writeCard } from './card'

const packDir = join(process.cwd(), 'content', 'default')
const folder = () => mkdtempSync(join(tmpdir(), 'bh-card-'))
// The smallest JPEG header there is, as far as a cover is checked.
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

/** A pack holding Mira, a whole character of a player's own, with a neutral sprite and a trait of theirs. */
async function miraPack() {
  const addonDir = join(folder(), 'addons')
  const start = loadWithAddons(packDir, addonDir).content
  const faye = start.loveInterests.find((li) => li.id === 'faye')!
  expect(saveTrait(addonDir, { id: 'dreamy', name: 'Dreamy', definition: 'Far away.' })).toEqual([])
  mkdirSync(join(addonDir, 'sprites', 'mira'), { recursive: true })
  writeFileSync(join(addonDir, 'sprites', 'mira', 'neutral.png'), 'a picture of Mira')
  const her = {
    ...faye,
    id: 'mira',
    name: 'Mira Vale',
    bio: `She dreams. ${'And dreams again. '.repeat(60)}`,
    faceY: 12,
    traitIds: ['dreamy'],
    friends: [],
    enemies: [],
    outfits: faye.outfits.map((outfit) => (outfit.id === faye.defaultOutfitId ? { ...outfit, sprites: { neutral: { image: `${ADDON_PREFIX}sprites/mira/neutral.png`, description: '' } } } : { ...outfit, sprites: {} })),
    animations: [],
    tonedAnimations: {},
    room: undefined,
    birthPictures: {},
    walkSprite: undefined,
    reactions: {},
    catchphrases: {}
  }
  expect(saveLoveInterest(addonDir, loadWithAddons(packDir, addonDir).content, her)).toEqual([])
  const { content, info } = loadWithAddons(packDir, addonDir)
  const path = join(folder(), 'mira.zip')
  await writePack(path, packManifest(content, { name: 'Mira', characters: {}, people: ['mira'], majors: [] }, info), (file) => join(addonDir, file.slice(ADDON_PREFIX.length)))
  return path
}

describe('a pack’s share card', () => {
  it('is made from what the pack holds, with the zip’s size and hash', async () => {
    const path = await miraPack()
    const manifest = await readPackManifest(path)
    expect(listable(manifest)).toBe(true)
    const facts = await fileFacts(path)
    expect(facts).toEqual({ bytes: readFileSync(path).length, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') })
    const card = cardFromManifest(manifest, { ...facts, gameVersion: '0.8.8' })
    expect(card).toMatchObject({ format: 1, packName: 'Mira', packBytes: facts.bytes, packSha256: facts.sha256, pictures: 1, clips: 0, sounds: 0 })
    expect(card.characters).toHaveLength(1)
    expect(card.characters[0]).toMatchObject({ id: 'mira', name: 'Mira Vale', traits: ['Dreamy'] })
    // A long bio is cut short, and says so.
    expect(card.characters[0].bio.length).toBeLessThanOrEqual(600)
    expect(card.characters[0].bio.endsWith('…')).toBe(true)
  })

  it('cuts its cover from her neutral sprite, read out of the zip', async () => {
    const path = await miraPack()
    const face = await cardFace(path, await readPackManifest(path))
    expect(face).toMatchObject({ name: 'Mira Vale', faceY: 12, type: 'image/png' })
    expect(Buffer.from(face!.picture!).toString()).toBe('a picture of Mira')
  })

  it('is written beside its pack and read back as it was', async () => {
    const path = await miraPack()
    const card = cardFromManifest(await readPackManifest(path), { ...(await fileFacts(path)), gameVersion: '0.8.8' })
    const target = cardPath(path)
    expect(target.endsWith('mira.card.zip')).toBe(true)
    await writeCard(target, card, JPEG)
    const read = await readCard(target)
    expect(read.card).toEqual(card)
    expect(new Uint8Array(read.cover)).toEqual(JPEG)
  })

  it('takes only a JPEG for a cover, and a card zip for a card', async () => {
    const path = await miraPack()
    const card = cardFromManifest(await readPackManifest(path), { ...(await fileFacts(path)), gameVersion: '0.8.8' })
    await expect(writeCard(join(folder(), 'x.card.zip'), card, new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).rejects.toThrow()
    await expect(readCard(path)).rejects.toThrow("That is not a pack's card.")
  })
})
