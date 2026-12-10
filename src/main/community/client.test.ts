import { describe, expect, it } from 'vitest'
import { CommunityClient, CommunityRefusal } from './client'

const listing = {
  id: 'abc',
  owner: { id: 'ada', name: 'Ada' },
  card: { format: 1, packName: 'Mira', packBytes: 10, packSha256: 'a'.repeat(64), gameVersion: '0.8.8', pictures: 1, clips: 0, sounds: 0, characters: [{ id: 'mira', name: 'Mira', age: 21 }] },
  url: 'https://files.example/mira.zip',
  description: '',
  tags: [],
  language: 'en',
  cover: 'abc-1.jpg',
  rating: { average: 0, count: 0 },
  downloads: 0,
  reports: 0,
  hidden: false,
  createdAt: '2026-12-10T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z'
}

/** A client whose listing answers every call with `reply`, and keeps what it was asked. */
function clientAnswering(reply: () => Response, token = '') {
  const asked: { url: string; init?: RequestInit }[] = []
  const client = new CommunityClient('https://community.test', () => token, async (input, init) => {
    asked.push({ url: String(input), init })
    return reply()
  })
  return { client, asked }
}

describe('the community client', () => {
  it('asks with the token when signed in, and checks what comes back', async () => {
    const { client, asked } = clientAnswering(() => Response.json({ listings: [listing] }), 'secret')
    expect((await client.list({ q: 'mira', sort: 'top' })).listings[0].id).toBe('abc')
    expect(asked[0].url).toBe('https://community.test/v1/listings?q=mira&sort=top')
    expect((asked[0].init?.headers as Record<string, string>).authorization).toBe('Bearer secret')
  })

  it('says a refusal in words, by its name', async () => {
    const { client } = clientAnswering(() => Response.json({ error: 'ownListing' }, { status: 403 }))
    const refused = await client.rate('abc', 5).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(CommunityRefusal)
    expect((refused as CommunityRefusal).code).toBe('ownListing')
    expect((refused as Error).message).toBe("You can't rate your own listing.")
  })

  it('takes no answer it does not understand', async () => {
    const { client } = clientAnswering(() => Response.json({ listings: [{ id: 'abc' }] }))
    await expect(client.list({})).rejects.toThrow('Community gave an answer the game does not understand.')
  })

  it('says so when the listing can’t be reached', async () => {
    const client = new CommunityClient('https://community.test', () => '', async () => {
      throw new Error('ENOTFOUND')
    })
    await expect(client.me()).rejects.toThrow("Community can't be reached: ENOTFOUND")
  })
})
