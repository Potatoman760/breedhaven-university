import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { EditorInfo } from '../../../../shared/editor'
import type { ContentPack } from '../../../../shared/model'
import { packChoices, packManifest, type PackChoices, type PackPicks, type PackPreview } from '../../../../shared/packs'
import { errorMessage } from '../../errors'
import { Button } from '../Button'
import { Dialog } from '../Dialog'
import { PackPreviewList, filesOf, importable } from '../PackPreview'
import { Group } from './fields'
import { cutCover } from '../community/cover'
import { t, type MessageKey } from '../../../../shared/i18n'

interface Props {
  content: ContentPack
  /** Called whenever a change has been written and the game's content reloaded. */
  onContent: (content: ContentPack) => void
  /** The switch between the sides of the editor, given a check to make before leaving this one. */
  switcher: (mayLeave: () => boolean) => ReactNode
  /** Goes to Community to list the card just made. */
  onShare: () => void
}

const KINDS: { kind: keyof PackPicks; title: MessageKey }[] = [
  { kind: 'outfits', title: 'editor.packs.outfits' },
  { kind: 'expressions', title: 'editor.packs.expressions' },
  { kind: 'acts', title: 'editor.packs.acts' }
]

const NOTHING: PackPicks = { outfits: [], expressions: [], acts: [] }
// What the list opens in place of a character: the majors.
const MAJORS = 'majors'

const countOf = (picks: PackPicks | undefined) => (picks ? picks.outfits.length + picks.expressions.length + picks.acts.length : 0)

/**
 * Packs: a player's own outfits, expressions, sex-acts, characters and majors put in a zip to pass on, and a zip from
 * someone else brought in. Things are chosen character by character. From source all of it can go in; a player has only their own.
 */
export function PacksEditor({ content, onContent, switcher, onShare }: Props) {
  const [info, setInfo] = useState<EditorInfo>()
  useEffect(() => {
    window.api.editor.info().then(setInfo, () => undefined)
  }, [])
  const choices = useMemo(() => (info ? packChoices(content, info) : { characters: [], majors: [] }), [content, info])
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<string>()
  const [picked, setPicked] = useState<Record<string, PackPicks>>({})
  const [people, setPeople] = useState<string[]>([])
  const [majors, setMajors] = useState<string[]>([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [issues, setIssues] = useState<string[]>([])
  const [preview, setPreview] = useState<PackPreview>()
  // A card was just made: it can be listed in Community straight away.
  const [carded, setCarded] = useState(false)

  const listed = choices.characters.filter((who) => who.name.toLowerCase().includes(search.trim().toLowerCase()))
  const showingMajors = openId === MAJORS
  const open = showingMajors ? undefined : (choices.characters.find((who) => who.id === openId) ?? listed[0])
  // One going whole counts once, whatever else was ticked for her.
  const items = people.length + majors.length + Object.entries(picked).reduce((total, [id, picks]) => total + (people.includes(id) ? 0 : countOf(picks)), 0)
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((one) => one !== id))

  const setPicks = (id: string, kind: keyof PackPicks, ids: string[]) => setPicked((now) => ({ ...now, [id]: { ...(now[id] ?? NOTHING), [kind]: ids } }))

  /**
   * Everything of hers a pack can take, chosen in one go to be looked over before the pack is made: one of the player's
   * own goes whole, and what she needs is found by her ids; one of the game's own gives every outfit, face and act.
   */
  const complete = (who: PackChoices) => {
    if (who.whole) setPeople((now) => (now.includes(who.id) ? now : [...now, who.id]))
    else setPicked((now) => ({ ...now, [who.id]: { outfits: who.outfits.map((one) => one.id), expressions: who.expressions.map((one) => one.id), acts: who.acts.map((one) => one.id) } }))
  }

  // What a whole character brings with her, found by her ids: as the pack would hold it.
  const comesWith = useMemo(() => {
    if (!info || !open || !people.includes(open.id)) return undefined
    const manifest = packManifest(content, { name: open.name, characters: {}, people: [open.id], majors: [] }, info)
    return [
      { title: t('editor.packs.traits'), names: manifest.traits.map((trait) => trait.name) },
      { title: t('editor.packs.majors'), names: manifest.majors.map(({ major }) => major.subject) },
      { title: t('editor.packs.expressions'), names: manifest.looks.expressions.map((face) => face.name) },
      { title: t('editor.packs.acts'), names: manifest.looks.acts.map((act) => act.name) },
      { title: t('editor.packs.groups'), names: manifest.groups.map((group) => group.name) }
    ].filter((part) => part.names.length > 0)
  }, [content, info, open, people])

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setIssues([])
    setStatus('')
    setCarded(false)
    try {
      await work()
    } catch (error) {
      setIssues([errorMessage(error)])
    } finally {
      setBusy(false)
    }
  }

  const create = () =>
    run(async () => {
      const made = await window.api.editor.exportPack({ name: name.trim(), characters: picked, people, majors })
      if (!made) return
      const saved = t(made.missing > 0 ? 'editor.packs.createdMissing' : 'editor.packs.created', { path: made.path, files: made.files, missing: made.missing })
      // A pack with a whole character in it gets its card beside it, for listing it in Community.
      const card = made.card && (await window.api.editor.writeCard(await cutCover(made.card)))
      setStatus(card ? `${saved} ${t('editor.packs.cardMade', card)}` : saved)
      setCarded(card !== undefined)
    })

  const cardFor = () =>
    run(async () => {
      const opened = await window.api.editor.openPackForCard()
      if (opened?.error) setIssues([opened.error])
      else if (opened?.card) {
        setStatus(t('editor.packs.cardMade', await window.api.editor.writeCard(await cutCover(opened.card))))
        setCarded(true)
      }
    })

  const look = () =>
    run(async () => {
      const opened = await window.api.editor.openPack()
      if (opened?.error) setIssues([opened.error])
      else if (opened?.preview) setPreview(opened.preview)
    })

  const install = () =>
    run(async () => {
      setPreview(undefined)
      const result = await window.api.editor.installPack()
      setIssues([...result.issues, ...result.notes])
      if (result.issues.length > 0) return
      onContent(result.content)
      const added = result.installed.length + result.majors.length
      setInfo(result.info)
      setStatus(added > 0 ? t('editor.packs.imported', { n: added }) : t('editor.packs.nothingToImport'))
    })

  return (
    <main className="editor">
      {switcher(() => true)}
      {preview && (
        <Dialog title={preview.name} onClose={() => setPreview(undefined)} noClose>
          <PackPreviewList preview={preview} />
          <div className="actions end">
            <Button variant="quiet" onClick={() => setPreview(undefined)}>
              {t('editor.packs.cancel')}
            </Button>
            <Button variant="primary" disabled={!importable(preview)} onClick={() => void install()}>
              {t('editor.packs.import')}
            </Button>
          </div>
        </Dialog>
      )}
      <aside className="editor-list">
        <input aria-label={t('editor.packs.searchLabel')} placeholder={t('editor.packs.searchLabel')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="editor-people">
          {choices.majors.length > 0 && (
            <button className={showingMajors ? 'courier-person selected' : 'courier-person'} onClick={() => setOpenId(MAJORS)}>
              <span>
                <strong>{t('editor.packs.majors')}</strong>
                {majors.length > 0 && <span className="hint">{t('editor.packs.selected', { n: majors.length })}</span>}
              </span>
            </button>
          )}
          {listed.map((who) => {
            const chosen = people.includes(who.id) ? 1 : countOf(picked[who.id])
            return (
              <button key={who.id} className={who.id === open?.id ? 'courier-person selected' : 'courier-person'} onClick={() => setOpenId(who.id)}>
                <span>
                  <strong>{who.name}</strong>
                  {chosen > 0 && <span className="hint">{t('editor.packs.selected', { n: chosen })}</span>}
                </span>
              </button>
            )
          })}
        </div>
      </aside>

      <section className="editor-main">
        <div className="editor-head">
          <div>
            <h1>{showingMajors ? t('editor.packs.majors') : (open?.name ?? t('editor.packs.title'))}</h1>
          </div>
          <div className="actions">
            {open && (
              <Button disabled={busy} title={t('editor.packs.completeTitle')} onClick={() => complete(open)}>
                {t('editor.packs.complete')}
              </Button>
            )}
            <Button disabled={busy} title={t('editor.packs.cardForTitle')} onClick={() => void cardFor()}>
              {t('editor.packs.cardFor')}
            </Button>
            <Button disabled={busy} onClick={() => void look()}>
              {busy ? t('editor.packs.importing') : t('editor.packs.import')}
            </Button>
          </div>
        </div>

        <div className="editor-body">
          {!open && !showingMajors && <p className="hint">{t(choices.characters.length === 0 ? 'editor.packs.noneYet' : 'editor.packs.pick')}</p>}
          {showingMajors && (
            <Group title={t('editor.packs.majors')}>
              <div className="pack-choices">
                {choices.majors.map((major) => (
                  <label key={major.code} className="inline">
                    <input type="checkbox" checked={majors.includes(major.code)} onChange={(e) => setMajors(toggle(majors, major.code, e.target.checked))} />
                    <span>{major.name}</span>
                    <span className="hint">{major.code}</span>
                  </label>
                ))}
              </div>
            </Group>
          )}
          {open?.whole && (
            <label className="inline" title={t('editor.packs.wholeTitle')}>
              <input type="checkbox" checked={people.includes(open.id)} onChange={(e) => setPeople(toggle(people, open.id, e.target.checked))} />
              <span>{t('editor.packs.whole')}</span>
              <span className="hint">{filesOf(open.whole)}</span>
            </label>
          )}
          {comesWith && comesWith.length > 0 && (
            <Group title={t('editor.packs.comesWith')}>
              <div className="pack-choices">
                {comesWith.map((part) => (
                  <p key={part.title}>
                    <strong>{part.title}</strong> <span className="hint">{part.names.join(', ')}</span>
                  </p>
                ))}
              </div>
            </Group>
          )}
          {open &&
            !people.includes(open.id) &&
            KINDS.map(({ kind, title }) => {
              const options = open[kind]
              if (options.length === 0) return null
              const chosen = picked[open.id]?.[kind] ?? []
              const all = chosen.length === options.length
              return (
                <Group key={kind} title={t(title)}>
                  <Button variant="quiet" size="small" className="pack-all" onClick={() => setPicks(open.id, kind, all ? [] : options.map((one) => one.id))}>
                    {t(all ? 'editor.packs.selectNone' : 'editor.packs.selectAll')}
                  </Button>
                  <div className="pack-choices">
                    {options.map((one) => (
                      <label key={one.id} className="inline">
                        <input
                          type="checkbox"
                          checked={chosen.includes(one.id)}
                          onChange={(e) => setPicks(open.id, kind, e.target.checked ? [...chosen, one.id] : chosen.filter((id) => id !== one.id))}
                        />
                        <span>{one.name}</span>
                        <span className="hint">{filesOf(one)}</span>
                      </label>
                    ))}
                  </div>
                </Group>
              )
            })}
        </div>

        <div className="editor-foot">
          <div className="editor-status">
            {issues.map((issue) => (
              <p key={issue} className="notice">
                {issue}
              </p>
            ))}
            {status && <p className="hint">{status}</p>}
            {!status && issues.length === 0 && items > 0 && <p className="hint">{t('editor.packs.summary', { items })}</p>}
          </div>
          {carded && <Button onClick={onShare}>{t('editor.packs.share')}</Button>}
          <input aria-label={t('editor.packs.name')} placeholder={t('editor.packs.name')} maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="primary" disabled={busy || items === 0 || name.trim() === ''} onClick={() => void create()}>
            {busy ? t('editor.packs.creating') : t('editor.packs.create')}
          </Button>
        </div>
      </section>
    </main>
  )
}
