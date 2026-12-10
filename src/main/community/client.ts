import { z } from 'zod'
import {
  ErrorReplySchema,
  ListingPageSchema,
  ListingSchema,
  MeSchema,
  RatedSchema,
  ReportedPageSchema,
  SignInReplySchema,
  type CommunityError,
  type Listing,
  type ListingPage,
  type ListingQuery,
  type ListingText,
  type Me,
  type Rated,
  type ReportedPage,
  type ShareCard
} from '../../shared/community'
import { t } from '../../shared/i18n'

const TIMEOUT_MS = 20_000
/** What the listing answers when there is nothing to say but that it was done. */
const OK = z.object({}).passthrough()

/** One of the listing's refusals, by name, said in the player's language. */
export class CommunityRefusal extends Error {
  constructor(readonly code: CommunityError) {
    super(t(`community.error.${code}`))
  }
}

/**
 * The game's side of the community listing. Every call is made from the main process: the window never reaches the
 * network, and the token signing a player in never leaves here. What the listing answers is checked before it is used.
 */
export class CommunityClient {
  constructor(
    readonly base: string,
    private readonly token: () => string,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  private async call<T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> {
    const token = this.token()
    let response: Response
    try {
      response = await this.fetchImpl(`${this.base}${path}`, {
        ...init,
        headers: { ...(token && { authorization: `Bearer ${token}` }), ...(init.headers as Record<string, string> | undefined) },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
    } catch (cause) {
      throw new Error(t('community.client.unreachable', { cause: (cause as Error).message }))
    }
    let body: unknown
    try {
      body = await response.json()
    } catch {
      throw new Error(t('community.client.badReply'))
    }
    if (!response.ok) {
      const refusal = ErrorReplySchema.safeParse(body)
      throw refusal.success ? new CommunityRefusal(refusal.data.error) : new Error(t('community.client.badReply'))
    }
    const parsed = schema.safeParse(body)
    if (!parsed.success) throw new Error(t('community.client.badReply'))
    return parsed.data
  }

  private send<T>(path: string, method: string, body: unknown, schema: z.ZodType<T>): Promise<T> {
    return this.call(path, schema, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
  }

  list(query: ListingQuery): Promise<ListingPage> {
    const search = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value === undefined || value === '' ? [] : [[key, String(value)]])))
    return this.call(`/v1/listings?${search}`, ListingPageSchema)
  }

  get(id: string): Promise<Listing> {
    return this.call(`/v1/listings/${encodeURIComponent(id)}`, ListingSchema)
  }

  me(): Promise<Me> {
    return this.call('/v1/me', MeSchema)
  }

  mine(): Promise<ListingPage> {
    return this.call('/v1/me/listings', ListingPageSchema)
  }

  private form(text: ListingText, card?: { card: ShareCard; cover: Uint8Array }): FormData {
    const body = new FormData()
    body.set('text', JSON.stringify(text))
    if (card) {
      body.set('card', JSON.stringify(card.card))
      body.set('cover', new Blob([new Uint8Array(card.cover)], { type: 'image/jpeg' }), 'cover.jpg')
    }
    return body
  }

  publish(text: ListingText, card: { card: ShareCard; cover: Uint8Array }): Promise<Listing> {
    return this.call('/v1/listings', ListingSchema, { method: 'POST', body: this.form(text, card) })
  }

  update(id: string, text: ListingText, card?: { card: ShareCard; cover: Uint8Array }): Promise<Listing> {
    return this.call(`/v1/listings/${encodeURIComponent(id)}`, ListingSchema, { method: 'PATCH', body: this.form(text, card) })
  }

  async remove(id: string, asAdmin: boolean): Promise<void> {
    if (asAdmin) await this.call(`/v1/admin/listings/${encodeURIComponent(id)}/remove`, OK, { method: 'POST' })
    else await this.call(`/v1/listings/${encodeURIComponent(id)}`, OK, { method: 'DELETE' })
  }

  rate(id: string, stars: number): Promise<Rated> {
    return this.send(`/v1/listings/${encodeURIComponent(id)}/rating`, 'PUT', { stars }, RatedSchema)
  }

  async report(id: string, reason: string): Promise<void> {
    await this.send(`/v1/listings/${encodeURIComponent(id)}/report`, 'POST', { reason }, OK)
  }

  /** Counts a download, once per signed-in player. What becomes of it does not matter to the player. */
  async downloaded(id: string): Promise<void> {
    if (!this.token()) return
    await this.call(`/v1/listings/${encodeURIComponent(id)}/downloaded`, OK, { method: 'POST' }).catch(() => undefined)
  }

  reported(): Promise<ReportedPage> {
    return this.call('/v1/admin/reported', ReportedPageSchema)
  }

  async restore(id: string): Promise<void> {
    await this.call(`/v1/admin/listings/${encodeURIComponent(id)}/restore`, OK, { method: 'POST' })
  }

  async ban(userId: string): Promise<void> {
    await this.call(`/v1/admin/users/${encodeURIComponent(userId)}/ban`, OK, { method: 'POST' })
  }

  /** Where the browser is sent to sign in. */
  signInPage(challenge: string, port: number): string {
    return `${this.base}/auth/start?challenge=${challenge}&port=${port}`
  }

  async exchange(verifier: string, code: string): Promise<string> {
    return (await this.send('/auth/exchange', 'POST', { verifier, code }, SignInReplySchema)).token
  }

  async signOut(): Promise<void> {
    await this.call('/auth/signout', OK, { method: 'POST' }).catch(() => undefined)
  }

  /** A cover's bytes, by its key. */
  async cover(key: string): Promise<Response> {
    return this.fetchImpl(`${this.base}/v1/covers/${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  }
}
