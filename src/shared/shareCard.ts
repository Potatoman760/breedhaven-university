import { BIO_LENGTH, CARD_FORMAT, type CardCharacter, type ShareCard } from './community'
import type { LoveInterest } from './model'
import { allPackFiles, sizeOf, type PackManifest } from './packs'

/** What is known of a pack's zip once it is written, and of the game that wrote it. */
export interface PackFacts {
  bytes: number
  sha256: string
  gameVersion: string
}

/** Text cut to a length, at a word where one is near, with an ellipsis to say so. */
function trimmed(text: string, length: number): string {
  const plain = text.replace(/\s+/g, ' ').trim()
  if (plain.length <= length) return plain
  const cut = plain.slice(0, length - 1)
  const space = cut.lastIndexOf(' ')
  return `${space > length * 0.6 ? cut.slice(0, space) : cut}…`
}

function cardCharacter(who: LoveInterest, manifest: PackManifest): CardCharacter {
  const subject = who.studies?.subject || who.teaching?.department
  return {
    id: who.id,
    name: who.name.slice(0, 80),
    age: who.age,
    role: trimmed(who.role, 200),
    ...(who.male && { male: { sire: who.male.sire } }),
    ...(who.kind && { kind: who.kind }),
    ...(subject && { subject: subject.slice(0, 120) }),
    bio: trimmed(who.bio, BIO_LENGTH),
    traits: who.traitIds.flatMap((id) => manifest.traits.find((trait) => trait.id === id)?.name.slice(0, 60) ?? []).slice(0, 30)
  }
}

/** Whether a pack can be listed: only one with a whole character in it says who it is about. */
export const listable = (manifest: PackManifest): boolean => manifest.people.length > 0

/** The card of a pack: its whole characters, what it holds in all, and the zip's size and hash. */
export function cardFromManifest(manifest: PackManifest, facts: PackFacts): ShareCard {
  return {
    format: CARD_FORMAT,
    packName: manifest.name.trim().slice(0, 64) || manifest.people[0]?.name.slice(0, 64) || 'Pack',
    packBytes: facts.bytes,
    packSha256: facts.sha256,
    gameVersion: facts.gameVersion.slice(0, 32),
    ...sizeOf(allPackFiles(manifest)),
    characters: manifest.people.slice(0, 50).map((who) => cardCharacter(who, manifest))
  }
}

/** The picture a card's cover is cut from: the first whole character's neutral sprite, as her portraits are. */
export function coverSource(manifest: PackManifest): { name: string; faceY: number; picture?: string } | undefined {
  const who = manifest.people[0]
  if (!who) return undefined
  const outfit = who.outfits.find((one) => one.id === who.defaultOutfitId) ?? who.outfits[0]
  const picture = (outfit?.sprites['neutral'] ?? Object.values(outfit?.sprites ?? {})[0])?.image
  return { name: who.name, faceY: who.faceY, ...(picture && { picture }) }
}
