import { useEffect, useState, type ReactNode } from 'react'
import { isSafeId, lookUsers, slugify, type EditorInfo, type EditorResult, type LookKind } from '../../../../shared/editor'
import { FACES } from '../../../../shared/comfy'
import { EXPRESSIONS, NSFW_POSES, faceDescription, faceDraws, isMoment, isSeeding, poseDescription, posesOf, type ContentPack, type CustomAct, type CustomExpression } from '../../../../shared/model'
import { errorMessage } from '../../errors'
import { Button } from '../Button'
import { useConfirm } from '../Confirm'
import { EditorFoot, Group, Text } from './fields'
import { t, type MessageKey } from '../../../../shared/i18n'

interface Props {
  content: ContentPack
  /** Called whenever a change has been written and the game's content reloaded. */
  onContent: (content: ContentPack) => void
  /** The switch between the sides of the editor, given a check to make before leaving this one. */
  switcher: (mayLeave: () => boolean) => ReactNode
}

// One face or one sex-act, whichever is open: a face has only some of an act's fields.
type Draft = { kind: LookKind } & CustomAct

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const blank = (kind: LookKind): Draft => ({ kind, id: '', name: '', description: '', draws: '', groupDraws: '', foursomeDraws: '', moment: false, seeding: false, manShown: true })

const HEADINGS: Record<LookKind, { title: MessageKey; add: MessageKey }> = {
  expressions: { title: 'editor.looks.expressions', add: 'editor.looks.newExpression' },
  acts: { title: 'editor.looks.acts', add: 'editor.looks.newAct' }
}

/** What is saved of the draft: a face has no flags. */
function saved(draft: Draft): CustomExpression | CustomAct {
  const { kind, ...look } = draft
  if (kind === 'acts') return look
  const { moment: _moment, seeding: _seeding, groupDraws: _groupDraws, foursomeDraws: _foursomeDraws, manShown: _manShown, ...face } = look
  return face
}

/** A draft of a face or an act as the content has it. */
const draftOf = (kind: LookKind, look: CustomExpression | CustomAct): Draft => ({ ...blank(kind), ...look })

/**
 * The standard ones, as the game has them, with whatever changes are laid over the code: shown as the added ones are.
 * Made as they are shown, so that what the LLM is told of an act is in the language the game is in now.
 */
const standardOf = (looks: ContentPack['looks']): Record<LookKind, Draft[]> => ({
  expressions: EXPRESSIONS.map((face) => ({ ...blank('expressions'), id: face, name: face, description: faceDescription(looks, face), draws: faceDraws(looks, face) ?? FACES[face] ?? '' })),
  acts: posesOf(looks).poses.filter((pose) => NSFW_POSES.some((known) => known.id === pose.id)).map((pose) => ({
    ...blank('acts'),
    id: pose.id,
    name: pose.name,
    description: poseDescription({ id: pose.id, description: '' }, [], looks.prompts),
    draws: pose.draws,
    groupDraws: pose.groupDraws ?? '',
    foursomeDraws: pose.foursomeDraws ?? '',
    manShown: pose.manShown ?? true,
    moment: isMoment(pose.id, [], looks.prompts),
    seeding: isSeeding(pose.id, [], looks.prompts)
  }))
})

/**
 * Faces and sex-acts added to the standard ones. Each is a slot for every character in her Media tab, offered to the
 * LLM for one who has its picture. The standard ones can be changed over the game's, all but their id and name, which
 * everything is filed and asked for under.
 */
export function LooksEditor({ content, onContent, switcher }: Props) {
  const first = content.looks.expressions[0]
  const [original, setOriginal] = useState<Draft | null>(first ? draftOf('expressions', first) : null)
  const [draft, setDraft] = useState<Draft>(original ?? blank('expressions'))
  const [issues, setIssues] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState<EditorInfo | null>(null)
  // A standard one is open: shown, and not to be changed.
  const [locked, setLocked] = useState(false)
  const { ask, dialog } = useConfirm()
  useEffect(() => {
    window.api.editor.info().then(setInfo, () => undefined)
  }, [])

  const isNew = original === null
  const dirty = !same(draft, original ?? blank(draft.kind))
  const mayLeave = () => !dirty || window.confirm(t('editor.common.discard'))
  const set = (patch: Partial<Draft>) => {
    setIssues([])
    setDraft((current) => ({ ...current, ...patch }))
  }
  // One that came with the game can be changed here but not taken away.
  const removable = !isNew && info?.looks[draft.kind][draft.id] !== 'base'

  function open(next: Draft | null, kind: LookKind = draft.kind, standard = false) {
    if (!mayLeave()) return
    setLocked(standard)
    setOriginal(next)
    setDraft(next ?? blank(kind))
    setIssues([])
    setStatus('')
  }

  /** Makes a change, and afterwards shows the one of the given id, or the first of its kind. */
  async function apply(change: Promise<EditorResult>, done: string, kind: LookKind, showId: string) {
    setBusy(true)
    try {
      const result = await change
      setIssues(result.issues)
      if (result.issues.length > 0) return
      onContent(result.content)
      setInfo(result.info)
      const all = result.content.looks[kind]
      const shown = all.find((look) => look.id === showId) ?? all[0]
      const next = shown ? draftOf(kind, shown) : null
      setLocked(false)
      setOriginal(next)
      setDraft(next ?? blank(kind))
      setStatus(done)
    } catch (error) {
      setStatus(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const standard = standardOf(content.looks)
  // A standard one is changed over the game's: into the base pack while the game is being written, and into the
  // player's add-ons otherwise. Words emptied are the game's again.
  async function saveStandard() {
    setBusy(true)
    try {
      const { description, draws, groupDraws, foursomeDraws, moment, seeding, manShown } = draft
      const result =
        draft.kind === 'acts'
          ? await window.api.editor.saveStandardLook({ kind: 'acts', id: draft.id, change: { description, draws, groupDraws, foursomeDraws, moment, seeding, manShown } })
          : await window.api.editor.saveStandardLook({ kind: 'expressions', id: draft.id, change: { description, draws } })
      setIssues(result.issues)
      if (result.issues.length > 0) return
      onContent(result.content)
      setInfo(result.info)
      const next = standardOf(result.content.looks)[draft.kind].find((one) => one.id === draft.id) ?? null
      setOriginal(next)
      if (next) setDraft(next)
      setStatus(t('editor.common.saved'))
    } catch (error) {
      setStatus(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  // Taking one away takes every picture filed under it: who loses one is named before it is done.
  const deleteDetail = (): string => {
    const { people, groups } = lookUsers(content, draft.kind, draft.id)
    const names = [...people.map((who) => who.name.split(' ')[0]), ...groups.map((group) => group.name)]
    return names.length === 0 ? t('editor.looks.deleteDetail') : t('editor.looks.deletePictures', { names: names.join(', '), count: names.length })
  }
  const isOpen = (kind: LookKind, id: string, standardOne: boolean) => !isNew && locked === standardOne && draft.kind === kind && id === original?.id

  return (
    <main className="editor">
      {switcher(mayLeave)}
      {dialog}
      <aside className="editor-list">
        {(['expressions', 'acts'] as const).map((kind) => (
          <div key={kind} className="editor-people">
            <span className="field-label">{t(HEADINGS[kind].title)}</span>
            <Button variant="primary" onClick={() => open(null, kind)}>
              {t(HEADINGS[kind].add)}
            </Button>
            {content.looks[kind].map((look) => (
              <button
                key={look.id}
                className={isOpen(kind, look.id, false) ? 'courier-person selected' : 'courier-person'}
                onClick={() => open(draftOf(kind, look), kind)}
              >
                <span>
                  <strong>{look.name}</strong>
                  <span className="hint">{look.id}</span>
                </span>
              </button>
            ))}
            {standard[kind].map((look) => (
              <button
                key={look.id}
                className={isOpen(kind, look.id, true) ? 'courier-person selected' : 'courier-person'}
                title={t('editor.looks.standard')}
                onClick={() => open(look, kind, true)}
              >
                <span>
                  {look.name}
                  <span className="hint">{t('editor.looks.standardHint')}</span>
                </span>
              </button>
            ))}
          </div>
        ))}
      </aside>

      <section className="editor-main">
        <div className="editor-head">
          <div>
            <h1>{draft.name || (isNew ? t(HEADINGS[draft.kind].add) : draft.id)}</h1>
            <span className="hint">{isNew ? t('editor.common.notSaved') : locked ? t('editor.looks.standard') : t(HEADINGS[draft.kind].title)}</span>
          </div>
        </div>

        <div className="editor-body">
          <Group title={t(HEADINGS[draft.kind].title)}>
            <div className="row">
              <Text label={t('editor.common.name')} value={draft.name} disabled={locked} onChange={(name) => set(isNew ? { name, id: slugify(name) } : { name })} />
              <Text label={t('editor.common.id')} value={draft.id} disabled={!isNew} onChange={(id) => set({ id: slugify(id) })} hint={isNew ? t('editor.common.idFixed') : undefined} />
            </div>
            <Text label={t('editor.looks.description')} llm value={draft.description} rows={2} onChange={(description) => set({ description })} />
            <Text
              label={t('editor.looks.draws')}
              value={draft.draws}
              rows={draft.kind === 'acts' ? 3 : 2}
              placeholder={draft.kind === 'acts' ? NSFW_POSES[0].draws : t('editor.looks.drawsFace')}
              onChange={(draws) => set({ draws })}
            />
            {draft.kind === 'acts' && (
              <Text
                label={t('editor.looks.groupDraws')}
                value={draft.groupDraws}
                rows={3}
                placeholder={NSFW_POSES[0].groupDraws}
                onChange={(groupDraws) => set({ groupDraws })}
              />
            )}
            {draft.kind === 'acts' && (
              <Text
                label={t('editor.looks.foursomeDraws')}
                value={draft.foursomeDraws}
                rows={3}
                placeholder={NSFW_POSES[0].foursomeDraws}
                onChange={(foursomeDraws) => set({ foursomeDraws })}
              />
            )}
            {draft.kind === 'acts' && (
              <div className="row checks">
                <label className="inline" title={t('editor.looks.momentTitle')}>
                  <input type="checkbox" checked={draft.moment} onChange={(e) => set({ moment: e.target.checked })} />
                  {t('editor.looks.moment')}
                </label>
                <label className="inline" title={t('editor.looks.manShownTitle')}>
                  <input type="checkbox" checked={draft.manShown} onChange={(e) => set({ manShown: e.target.checked })} />
                  {t('editor.looks.manShown')}
                </label>
                <label className="inline" title={t('editor.looks.seedingTitle')}>
                  <input type="checkbox" checked={draft.seeding} onChange={(e) => set({ seeding: e.target.checked })} />
                  {t('editor.looks.seeding')}
                </label>
              </div>
            )}
          </Group>
        </div>

        {locked && (
          <EditorFoot
            issues={issues}
            status={status}
            busy={busy}
            dirty={dirty}
            canSave
            onUndo={() => (setDraft(original ?? blank(draft.kind)), setIssues([]))}
            onSave={() => void saveStandard()}
          />
        )}
        {!locked && <EditorFoot
          issues={issues}
          status={status}
          busy={busy}
          dirty={dirty}
          canSave={isSafeId(draft.id) && draft.name.trim() !== ''}
          onUndo={() => (setDraft(original ?? blank(draft.kind)), setIssues([]))}
          onSave={() => apply(window.api.editor.saveLook({ kind: draft.kind, look: saved(draft) }), t('editor.common.saved'), draft.kind, draft.id)}
          remove={
            removable
              ? {
                  label: t('editor.common.delete'),
                  onClick: async () =>
                    (await ask({ title: t('editor.common.deleteNamed', { name: draft.name }), detail: deleteDetail(), confirm: t('editor.common.delete'), grave: true })) &&
                    apply(window.api.editor.deleteLook({ kind: draft.kind, id: draft.id }), t('editor.common.deleted'), draft.kind, '')
                }
              : undefined
          }
        />}
      </section>
    </main>
  )
}
