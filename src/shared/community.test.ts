import { describe, expect, it } from 'vitest'
import { ListingTextSchema, PackLinkSchema, ShareCardSchema, coverCrop, rankScore } from './community'

describe('a cover', () => {
  it('is cut as the game’s portraits are: the middle of the sprite, at her face', () => {
    const crop = coverCrop(1040, 1520, 0)
    expect(crop).toEqual({ x: 320, y: 0, width: 400, height: (400 * 448) / 384 })
    expect(coverCrop(1040, 1520, 100).y).toBeCloseTo(1520 - (400 * 448) / 384)
    expect(coverCrop(1040, 1520, 50).y).toBeCloseTo((1520 - (400 * 448) / 384) / 2)
  })

  it('never reaches past the sprite, however short it is or wherever her face is said to be', () => {
    const crop = coverCrop(1040, 200, 250)
    expect(crop.height).toBe(200)
    expect(crop.y).toBe(0)
  })
})

describe('the best listings', () => {
  it('are not topped by one five-star rating', () => {
    expect(rankScore(5, 1)).toBeLessThan(rankScore(4.5 * 40, 40))
    expect(rankScore(0, 0)).toBe(3)
  })
})

describe('what a maker gives', () => {
  it('is a link on the web, and only that', () => {
    expect(PackLinkSchema.safeParse('https://example.com/mira.zip').success).toBe(true)
    expect(PackLinkSchema.safeParse('http://example.com/mira.zip').success).toBe(false)
    expect(PackLinkSchema.safeParse('file:///C:/mira.zip').success).toBe(false)
    expect(PackLinkSchema.safeParse('mira.zip').success).toBe(false)
  })

  it('has tags made plain', () => {
    expect(ListingTextSchema.parse({ url: 'https://example.com/a.zip', tags: [' Goth ', 'Teacher'] }).tags).toEqual(['goth', 'teacher'])
    expect(ListingTextSchema.safeParse({ url: 'https://example.com/a.zip', tags: ['<script>'] }).success).toBe(false)
  })
})

describe('a card', () => {
  const card = {
    format: 1,
    packName: 'Mira',
    packBytes: 10,
    packSha256: 'a'.repeat(64),
    gameVersion: '0.8.8',
    pictures: 1,
    clips: 0,
    sounds: 0,
    characters: [{ id: 'mira', name: 'Mira', age: 21 }]
  }

  it('is taken with its characters of age', () => {
    expect(ShareCardSchema.safeParse(card).success).toBe(true)
  })

  it('is refused with a character under 18, or none', () => {
    expect(ShareCardSchema.safeParse({ ...card, characters: [{ id: 'mira', name: 'Mira', age: 17 }] }).success).toBe(false)
    expect(ShareCardSchema.safeParse({ ...card, characters: [] }).success).toBe(false)
  })
})
