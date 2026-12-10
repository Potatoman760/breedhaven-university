import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { LISTING_SORTS, type Listing, type ListingSort, type Me } from '../../../../shared/community'
import type { ContentPack } from '../../../../shared/model'
import { t } from '../../../../shared/i18n'
import { errorMessage } from '../../errors'
import { Button } from '../Button'
import { Stars } from '../Stars'
import { coverUrl } from './cover'
import { ListingDialog } from './ListingDialog'
import { PublishDialog } from './PublishDialog'

type View = 'browse' | 'mine' | 'reported'

interface Props {
  /** The game's content after a pack has been imported into it. */
  onContent: (content: ContentPack) => void
  /** The switch between the sides of the editor. */
  switcher: (mayLeave: () => boolean) => ReactNode
  /** Come from Packs to list the card just made: the listing dialog opens with it. */
  share?: boolean
  /** The card from Packs has been taken up. */
  onShared?: () => void
}

/** A listing in a grid: its cover, its name, who made it, and how it is liked. */
function ListingCard({ listing, onOpen }: { listing: Listing; onOpen: () => void }) {
  return (
    <Button variant="quiet" className="listing-card" onClick={onOpen}>
      <img src={coverUrl(listing)} alt="" loading="lazy" draggable={false} />
      <span className="listing-card-text">
        <strong title={listing.card.packName}>{listing.card.packName}</strong>
        <span className="listing-card-by">{t('community.card.by', { name: listing.owner.name })}</span>
        <span className="listing-score">
          <Stars value={listing.rating.average} />
          <span>{t('community.card.ratings', { n: listing.rating.count, downloads: listing.downloads })}</span>
        </span>
        {listing.hidden && <span className="notice">{t('community.card.hidden')}</span>}
      </span>
    </Button>
  )
}

/**
 * Community, beside Packs in the editor: characters other players made, found, rated and downloaded into the game, and
 * a player's own packs listed by their cards. The listing keeps what a pack is and where its maker put it; the pack
 * comes from there.
 */
export function CommunityEditor({ onContent, switcher, share, onShared }: Props) {
  const [me, setMe] = useState<Me>()
  const [signingIn, setSigningIn] = useState(false)
  const [view, setView] = useState<View>('browse')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState<{ q: string; tag?: string; sort: ListingSort }>({ q: '', sort: 'new' })
  const [listings, setListings] = useState<Listing[]>([])
  const [reasons, setReasons] = useState<Record<string, string[]>>({})
  const [next, setNext] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const [open, setOpen] = useState<Listing>()
  // Listing a pack: a new one (with the card just made, when come from Packs), or one of the player's own to change.
  const [publishing, setPublishing] = useState<{ listing?: Listing; lastCard?: boolean }>()

  useEffect(() => {
    if (!share) return
    setPublishing({ lastCard: true })
    onShared?.()
  }, [share, onShared])

  /** Asks who is signed in: the main process keeps that, whatever this side last heard. */
  const refresh = useCallback(
    () =>
      window.api.community.status().then(
        (status) => {
          setMe(status.me)
          if (status.error) setIssue(status.error)
        },
        () => undefined
      ),
    []
  )
  useEffect(() => {
    void refresh()
    // Coming back from the browser, where the player signed in.
    const back = () => void refresh()
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [refresh])

  const load = useCallback(
    async (more?: string) => {
      setBusy(true)
      setIssue('')
      try {
        if (view === 'browse') {
          const page = await window.api.community.list({ q: query.q || undefined, tag: query.tag, sort: query.sort, cursor: more })
          setListings((now) => (more ? [...now, ...page.listings] : page.listings))
          setNext(page.next)
        } else if (view === 'mine') {
          setListings((await window.api.community.mine()).listings)
          setNext(undefined)
        } else {
          const page = await window.api.community.reported()
          setListings(page.listings)
          setReasons(page.reasons)
          setNext(undefined)
        }
      } catch (error) {
        setIssue(errorMessage(error))
      } finally {
        setBusy(false)
      }
    },
    [view, query]
  )
  useEffect(() => {
    void load()
  }, [load])

  async function signIn() {
    setSigningIn(true)
    setIssue('')
    try {
      setMe(await window.api.community.signIn())
    } catch (error) {
      setIssue(errorMessage(error))
    } finally {
      setSigningIn(false)
      void refresh()
    }
  }

  async function signOut() {
    await window.api.community.signOut()
    setMe(undefined)
    setView('browse')
  }

  /** A listing as it now is after something was done to it; nothing when it is gone. */
  const changed = (id: string, listing: Listing | null) => {
    setListings((now) => (listing ? now.map((one) => (one.id === id ? listing : one)) : now.filter((one) => one.id !== id)))
    setOpen(listing ?? undefined)
  }

  const views: View[] = ['browse', ...(me ? (['mine'] as View[]) : []), ...(me?.admin ? (['reported'] as View[]) : [])]
  const VIEW_LABELS = { browse: t('community.panel.browse'), mine: t('community.panel.mine'), reported: t('community.panel.reported') }
  const SORT_LABELS = { new: t('community.panel.sortNew'), top: t('community.panel.sortTop'), downloads: t('community.panel.sortDownloads') }

  return (
    <main className="editor">
      {switcher(() => true)}
      <aside className="editor-list">
        <div className="community-account">
          {me ? (
            <>
              <span className="hint">{t('community.panel.signedInAs', { name: me.name })}</span>
              <Button variant="quiet" size="small" onClick={() => void signOut()}>
                {t('community.panel.signOut')}
              </Button>
            </>
          ) : signingIn ? (
            <>
              <span className="hint">{t('community.panel.waiting')}</span>
              <Button variant="quiet" size="small" onClick={() => void window.api.community.cancelSignIn()}>
                {t('community.panel.stop')}
              </Button>
            </>
          ) : (
            <Button title={t('community.panel.signInTitle')} onClick={() => void signIn()}>
              {t('community.panel.signIn')}
            </Button>
          )}
        </div>
        <div className="editor-people">
          {views.map((name) => (
            <button key={name} className={view === name ? 'courier-person selected' : 'courier-person'} onClick={() => setView(name)}>
              <span>
                <strong>{VIEW_LABELS[name]}</strong>
              </span>
            </button>
          ))}
        </div>
      </aside>

      <section className="editor-main">
        <div className="editor-head">
          <div>
            <h1>{VIEW_LABELS[view]}</h1>
          </div>
          <div className="actions">
            {me && (
              <Button variant="primary" onClick={() => setPublishing({})}>
                {t('community.panel.publish')}
              </Button>
            )}
          </div>
        </div>

        {view === 'browse' && (
          <form
            className="community-search"
            onSubmit={(event) => {
              event.preventDefault()
              setQuery({ ...query, q: search.trim() })
            }}
          >
            <input aria-label={t('community.panel.search')} placeholder={t('community.panel.search')} value={search} maxLength={80} onChange={(e) => setSearch(e.target.value)} />
            <select aria-label={t('community.panel.sort')} value={query.sort} onChange={(e) => setQuery({ ...query, sort: e.target.value as ListingSort })}>
              {LISTING_SORTS.map((sort) => (
                <option key={sort} value={sort}>
                  {SORT_LABELS[sort]}
                </option>
              ))}
            </select>
            {query.tag && (
              <Button variant="quiet" size="small" title={t('community.panel.clearTag')} onClick={() => setQuery({ ...query, tag: undefined })}>
                {t('community.panel.tag', { tag: query.tag })}
              </Button>
            )}
            <Button type="submit" size="small">
              {t('community.panel.find')}
            </Button>
          </form>
        )}

        <div className="editor-body">
          <div className="listing-grid">
            {listings.map((listing) => (
              <ListingCard key={listing.id} listing={listing} onOpen={() => setOpen(listing)} />
            ))}
          </div>
          {!busy && listings.length === 0 && !issue && <p className="hint">{t(view === 'mine' ? 'community.panel.noneMine' : 'community.panel.none')}</p>}
          {next && !busy && (
            <div className="actions">
              <Button onClick={() => void load(next)}>{t('community.panel.more')}</Button>
            </div>
          )}
        </div>

        <div className="editor-foot">
          <div className="editor-status">
            {issue && <p className="notice">{issue}</p>}
            {busy && <p className="hint">{t('community.panel.loading')}</p>}
          </div>
        </div>
      </section>

      {/* One dialog at a time: Escape closes the one that is up. */}
      {publishing ? (
        <PublishDialog
          listing={publishing.listing}
          lastCard={publishing.lastCard}
          onDone={(listing) => {
            setPublishing(undefined)
            if (publishing.listing) changed(publishing.listing.id, listing)
            else {
              if (view === 'mine' || view === 'browse') setListings((now) => [listing, ...now])
              setOpen(listing)
            }
          }}
          onClose={() => setPublishing(undefined)}
        />
      ) : (
        open && (
          <ListingDialog
            listing={open}
            me={me}
            reasons={reasons[open.id]}
            onTag={(tag) => {
              setOpen(undefined)
              setView('browse')
              setQuery({ ...query, tag })
            }}
            onChanged={(listing) => changed(open.id, listing)}
            onEdit={() => setPublishing({ listing: open })}
            onContent={onContent}
            onClose={() => setOpen(undefined)}
          />
        )
      )}
    </main>
  )
}
