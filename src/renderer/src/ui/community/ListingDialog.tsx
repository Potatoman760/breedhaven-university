import { useEffect, useState } from 'react'
import type { Listing, Me } from '../../../../shared/community'
import type { ContentPack } from '../../../../shared/model'
import type { CommunityDownload } from '../../../../shared/types'
import { t } from '../../../../shared/i18n'
import { errorMessage } from '../../errors'
import { Button } from '../Button'
import { useConfirm } from '../Confirm'
import { Dialog } from '../Dialog'
import { Facts } from '../Facts'
import { PackPreviewList, importable } from '../PackPreview'
import { StarPicker, Stars } from '../Stars'
import { coverUrl } from './cover'

interface Props {
  listing: Listing
  me?: Me
  /** Why it was reported, for an admin. */
  reasons?: string[]
  /** Shows the listings with a tag. */
  onTag: (tag: string) => void
  /** The listing as it now is; null once it is gone. */
  onChanged: (listing: Listing | null) => void
  onEdit: () => void
  onContent: (content: ContentPack) => void
  onClose: () => void
}

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)

/** One listing: what is in the pack, how it is rated, and the way to download it into the game, rate it or report it. */
export function ListingDialog({ listing, me, reasons, onTag, onChanged, onEdit, onContent, onClose }: Props) {
  const { ask, dialog } = useConfirm()
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState<{ received: number; total: number }>()
  const [downloaded, setDownloaded] = useState<CommunityDownload>()
  const [reporting, setReporting] = useState(false)
  const [reason, setReason] = useState('')
  const mine = me?.id === listing.owner.id
  useEffect(() => window.api.community.onDownloadProgress(setProgress), [])

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setIssue('')
    setStatus('')
    try {
      await work()
    } catch (error) {
      setIssue(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const download = () =>
    run(async () => {
      setProgress(undefined)
      const got = await window.api.community.download(listing.id)
      setProgress(undefined)
      if (got.error) setIssue(got.error)
      else setDownloaded(got)
    })

  const install = () =>
    run(async () => {
      const result = await window.api.editor.installPack()
      setDownloaded(undefined)
      if (result.issues.length > 0 || result.notes.length > 0) setIssue([...result.issues, ...result.notes].join(' '))
      if (result.issues.length > 0) return
      onContent(result.content)
      setStatus(t('community.listing.imported', { n: result.installed.length + result.majors.length }))
    })

  const rate = (stars: number) =>
    run(async () => {
      const rated = await window.api.community.rate({ id: listing.id, stars })
      onChanged({ ...listing, ...rated })
    })

  const report = () =>
    run(async () => {
      await window.api.community.report({ id: listing.id, reason: reason.trim() })
      setReporting(false)
      setReason('')
      setStatus(t('community.listing.reported'))
    })

  const remove = (asAdmin: boolean) =>
    run(async () => {
      if (!(await ask({ title: t('community.listing.removeTitle', { name: listing.card.packName }), detail: t('community.listing.removeDetail'), confirm: t('community.listing.remove'), grave: true }))) return
      await window.api.community.remove({ id: listing.id, asAdmin })
      onChanged(null)
    })

  const restore = () =>
    run(async () => {
      await window.api.community.restore(listing.id)
      onChanged({ ...listing, hidden: false, reports: 0 })
    })

  const ban = () =>
    run(async () => {
      if (!(await ask({ title: t('community.listing.banTitle', { name: listing.owner.name }), detail: t('community.listing.banDetail'), confirm: t('community.listing.ban'), grave: true }))) return
      await window.api.community.ban(listing.owner.id)
      onChanged(null)
    })

  const { card } = listing
  return (
    <Dialog title={card.packName} note={t('community.card.by', { name: listing.owner.name })} wide onClose={onClose}>
      {dialog}
      <div className="listing-detail">
        <img className="listing-cover" src={coverUrl(listing)} alt="" draggable={false} />
        <div className="listing-body">
          <Facts
            facts={[
              { label: t('community.listing.rating'), value: <Stars value={listing.rating.average} />, note: t('community.listing.ratingCount', { n: listing.rating.count }) },
              { label: t('community.listing.downloads'), value: listing.downloads },
              { label: t('community.listing.size'), value: t('community.listing.megabytes', { n: megabytes(card.packBytes) }) },
              { label: t('community.listing.files'), value: card.pictures + card.clips + card.sounds, note: t('editor.packs.files', { pictures: card.pictures, clips: card.clips, both: card.pictures > 0 && card.clips > 0 }) },
              { label: t('community.listing.updated'), value: new Date(listing.updatedAt).toLocaleDateString(), title: t('community.listing.gameVersion', { version: card.gameVersion }) }
            ]}
          />
          {listing.description && <p className="listing-description">{listing.description}</p>}
          {listing.tags.length > 0 && (
            <div className="listing-tags">
              {listing.tags.map((tag) => (
                <Button key={tag} variant="quiet" size="small" onClick={() => onTag(tag)}>
                  {tag}
                </Button>
              ))}
            </div>
          )}
          {card.characters.map((who) => (
            <section key={who.id} className="listing-character">
              <strong>
                {who.name}, {who.age}{who.male && (who.male.sire ? ' - Male (True Sire)' : ' - Male (non-sire)')}
              </strong>
              {[who.role, who.subject].filter(Boolean).length > 0 && <span className="hint">{[who.role, who.subject].filter(Boolean).join(' · ')}</span>}
              {who.bio && <p>{who.bio}</p>}
              {who.traits.length > 0 && <span className="hint">{who.traits.join(', ')}</span>}
            </section>
          ))}
          {reasons && reasons.length > 0 && (
            <section className="listing-reasons">
              <strong>{t('community.listing.reasons', { n: listing.reports })}</strong>
              {reasons.map((said, i) => (
                <p key={i} className="hint">
                  {said}
                </p>
              ))}
            </section>
          )}
        </div>
      </div>

      {downloaded?.preview && (
        <section className="listing-import">
          <PackPreviewList preview={downloaded.preview} />
          {!downloaded.hashMatches && <p className="notice">{t('community.listing.changedSince')}</p>}
          <div className="actions end">
            <Button variant="quiet" onClick={() => setDownloaded(undefined)}>
              {t('editor.packs.cancel')}
            </Button>
            <Button variant="primary" disabled={busy || !importable(downloaded.preview)} onClick={() => void install()}>
              {t('editor.packs.import')}
            </Button>
          </div>
        </section>
      )}
      {progress && busy && (
        <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress.received / Math.max(1, progress.total)) * 100)}>
          <div style={{ width: `${Math.min(100, (progress.received / Math.max(1, progress.total)) * 100)}%` }} />
        </div>
      )}
      {reporting && (
        <div className="listing-report">
          <textarea rows={2} maxLength={500} placeholder={t('community.listing.reasonPlaceholder')} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          <div className="actions end">
            <Button variant="quiet" size="small" onClick={() => setReporting(false)}>
              {t('editor.packs.cancel')}
            </Button>
            <Button variant="danger" size="small" disabled={busy || reason.trim() === ''} onClick={() => void report()}>
              {t('community.listing.sendReport')}
            </Button>
          </div>
        </div>
      )}
      {issue && <p className="notice">{issue}</p>}
      {status && <p className="hint">{status}</p>}

      <div className="listing-actions">
        {me && !mine && (
          <span className="listing-rate">
            <span className="hint">{t('community.listing.yourRating')}</span>
            <StarPicker value={listing.myStars} disabled={busy} onPick={(stars) => void rate(stars)} />
          </span>
        )}
        <span className="actions">
          {me && !mine && !reporting && (
            <Button variant="quiet" size="small" disabled={busy} onClick={() => setReporting(true)}>
              {t('community.listing.report')}
            </Button>
          )}
          {mine && (
            <Button size="small" disabled={busy} onClick={onEdit}>
              {t('community.listing.edit')}
            </Button>
          )}
          {(mine || me?.admin) && (
            <Button variant="danger" size="small" disabled={busy} onClick={() => void remove(!mine)}>
              {t('community.listing.remove')}
            </Button>
          )}
          {me?.admin && !mine && (
            <>
              {(listing.hidden || listing.reports > 0) && (
                <Button size="small" disabled={busy} onClick={() => void restore()}>
                  {t('community.listing.restore')}
                </Button>
              )}
              <Button variant="danger" size="small" disabled={busy} onClick={() => void ban()}>
                {t('community.listing.ban')}
              </Button>
            </>
          )}
          <Button size="small" title={listing.url} onClick={() => window.open(listing.url)}>
            {t('community.listing.openLink')}
          </Button>
          {busy && progress ? (
            <Button variant="quiet" onClick={() => void window.api.community.cancelDownload()}>
              {t('community.panel.stop')}
            </Button>
          ) : (
            <Button variant="primary" disabled={busy} onClick={() => void download()}>
              {t('community.listing.download')}
            </Button>
          )}
        </span>
      </div>
    </Dialog>
  )
}
