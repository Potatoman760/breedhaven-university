import type { PackChoice, PackPreview } from '../../../shared/packs'
import { t } from '../../../shared/i18n'

/** How many files of each kind, in a few words. */
export const filesOf = ({ pictures, clips, sounds }: Pick<PackChoice, 'pictures' | 'clips' | 'sounds'>): string =>
  [t('editor.packs.files', { pictures, clips, both: pictures > 0 && clips > 0 }), sounds > 0 ? t('editor.packs.sounds', { n: sounds }) : ''].filter((part) => part !== '').join(' · ')

/** Whether importing would bring anything: someone to have it, or a subject this game lacks. */
export const importable = (preview: PackPreview): boolean => preview.characters.some((who) => who.present) || preview.people.length > 0 || preview.majors.some((major) => !major.present)

/** What importing a pack would do, character by character: shown in Edit > Packs, and after a download from Community. */
export function PackPreviewList({ preview }: { preview: PackPreview }) {
  return (
    <div className="pack-preview">
      {preview.looks.length > 0 && <p className="hint">{t('editor.packs.previewNew', { names: preview.looks.join(', ') })}</p>}
      {preview.majors.map((major) => (
        <section key={major.name}>
          <strong>{major.present ? t('editor.packs.keepsOwn', { name: major.name }) : major.name}</strong>
        </section>
      ))}
      {preview.people.map((who) => (
        <section key={who.id}>
          <strong>{who.name}</strong>
          <span className="hint">{filesOf(who)}</span>
          {who.replaces && <span className="notice">{t('editor.packs.previewReplacesWhole')}</span>}
        </section>
      ))}
      {preview.groups.length > 0 && <p className="hint">{t('editor.packs.previewGroups', { names: preview.groups.map((group) => group.name).join(', ') })}</p>}
      {preview.characters.map((who) => (
        <section key={who.id}>
          <strong>{who.name}</strong>
          {who.present ? (
            <>
              {[...who.outfits, ...who.expressions, ...who.acts].length > 0 && <span>{[...who.outfits, ...who.expressions, ...who.acts].join(', ')}</span>}
              <span className="hint">{t('editor.packs.files', { pictures: who.pictures, clips: who.clips, both: who.pictures > 0 && who.clips > 0 })}</span>
              {who.replaces.length > 0 && <span className="notice">{t('editor.packs.previewReplaces', { names: [...new Set(who.replaces)].join(', ') })}</span>}
            </>
          ) : (
            <span className="hint">{t('editor.packs.previewAbsent')}</span>
          )}
        </section>
      ))}
    </div>
  )
}
