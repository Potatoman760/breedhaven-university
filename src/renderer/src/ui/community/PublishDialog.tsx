import { useEffect, useState, type FormEvent } from 'react'
import { MAX_TAGS, PackLinkSchema, TagSchema, type Listing, type ShareCard } from '../../../../shared/community'
import { currentLanguage, t } from '../../../../shared/i18n'
import { errorMessage } from '../../errors'
import { useLanguageView } from '../../language'
import { Button } from '../Button'
import { Dialog } from '../Dialog'
import { coverUrl } from './cover'

interface Props {
  /** One of the player's own to change; a new listing without. */
  listing?: Listing
  /** Starts with the card just made in Packs. */
  lastCard?: boolean
  onDone: (listing: Listing) => void
  onClose: () => void
}

/** Tags as typed, between commas, made plain; those that can't be one are left out. */
const tagsOf = (typed: string): string[] => [...new Set(typed.split(',').flatMap((tag) => (tag.trim() ? TagSchema.safeParse(tag).data ?? [] : [])))].slice(0, MAX_TAGS)

/**
 * Listing a pack: its card (made beside the pack in Edit > Packs), the link to where its maker put the zip, and what
 * they say of it. The pack itself never goes to the listing. A listing of one's own is changed here too.
 */
export function PublishDialog({ listing, lastCard, onDone, onClose }: Props) {
  const languages = useLanguageView()
  const [card, setCard] = useState<{ card: ShareCard; cover: string }>()
  const [url, setUrl] = useState(listing?.url ?? '')
  const [description, setDescription] = useState(listing?.description ?? '')
  const [tags, setTags] = useState(listing?.tags.join(', ') ?? '')
  const [language, setLanguage] = useState(listing?.language ?? currentLanguage())
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')

  const linkOk = PackLinkSchema.safeParse(url).success
  const shown = card ?? (listing && { card: listing.card, cover: coverUrl(listing) })

  async function pick(last = false) {
    setIssue('')
    const picked = await window.api.community.pickCard(last)
    if (picked?.error) setIssue(picked.error)
    else if (picked?.card && picked.cover) setCard({ card: picked.card, cover: picked.cover })
  }

  // Come from Packs: the card just made, already chosen.
  useEffect(() => {
    if (lastCard) void pick(true)
  }, [lastCard])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setIssue('')
    try {
      const text = { url: url.trim(), description: description.trim(), tags: tagsOf(tags), language }
      onDone(listing ? await window.api.community.update({ id: listing.id, text, withCard: card !== undefined }) : await window.api.community.publish(text))
    } catch (error) {
      setIssue(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title={listing ? t('community.publish.editTitle', { name: listing.card.packName }) : t('community.publish.title')} onClose={onClose}>
      <form className="publish" onSubmit={(event) => void submit(event)}>
        <div className="publish-card">
          {shown ? (
            <>
              <img className="listing-cover small" src={shown.cover} alt="" draggable={false} />
              <div>
                <strong>{shown.card.packName}</strong>
                <span className="hint">{shown.card.characters.map((who) => who.name).join(', ')}</span>
              </div>
            </>
          ) : (
            <span className="hint">{t('community.publish.noCard')}</span>
          )}
          <Button title={t('community.publish.pickTitle')} onClick={() => void pick()}>
            {listing ? t('community.publish.newCard') : t('community.publish.pick')}
          </Button>
        </div>
        <label>
          {t('community.publish.link')}
          <input type="url" required value={url} maxLength={500} placeholder="https://" title={t('community.publish.linkTitle')} onChange={(e) => setUrl(e.target.value)} />
        </label>
        <label>
          {t('community.publish.description')}
          <textarea rows={5} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label>
          {t('community.publish.tags')}
          <input value={tags} maxLength={200} title={t('community.publish.tagsTitle', { n: MAX_TAGS })} onChange={(e) => setTags(e.target.value)} />
        </label>
        {languages && (
          <label>
            {t('community.publish.language')}
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              {[...languages.languages, ...(languages.languages.some((one) => one.id === language) ? [] : [{ id: language, name: language }])].map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {issue && <p className="notice">{issue}</p>}
        <div className="actions end">
          <Button variant="quiet" onClick={onClose}>
            {t('editor.packs.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !linkOk || (!listing && !card)}>
            {busy ? t('community.publish.sending') : listing ? t('community.publish.save') : t('community.publish.publish')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
