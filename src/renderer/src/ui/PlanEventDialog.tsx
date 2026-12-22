import { useState } from 'react'
import { checkGroupPlan, describeWhen, firstNames, MAX_INVITED, type GroupPlanCheck, type GroupPlanRequest } from '../../../shared/game'
import type { ContentPack, GameState } from '../../../shared/model'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { ScheduleDialog } from './ScheduleDialog'
import { t } from '../../../shared/i18n'

interface Props {
  content: ContentPack
  state: GameState
  /** Those he can message, to invite. */
  contactIds: string[]
  onSend: (request: GroupPlanRequest) => void
  onClose: () => void
}

/**
 * A plan he makes from his phone for some of those he can message. When everyone can, it goes to them at once; when
 * someone cannot, he is told who and why, and can move it to when all of them can, or keep it with those who can.
 */
export function PlanEventDialog({ content, state, contactIds, onSend, onClose }: Props) {
  const [stuck, setStuck] = useState<{ request: GroupPlanRequest; check: Extract<GroupPlanCheck, { ok: false }> }>()

  // Asked over the plan, so that going back to it keeps what he wrote.
  const asked = (() => {
    if (!stuck) return null
    const { request, check } = stuck
    return (
      <Dialog title={t('screens.schedule.notEveryone')} onClose={() => setStuck(undefined)} narrow>
        <ul className="plan-busy">
          {check.mine.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
          {check.busy.flatMap((one) => one.reasons).map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
        <div className="actions">
          {check.movedTo !== undefined && (
            <Button variant="primary" onClick={() => onSend({ ...request, time: check.movedTo! })}>
              {t('screens.schedule.moveTo', { when: describeWhen(content, check.movedTo) })}
            </Button>
          )}
          {check.freeIds.length > 0 && (
            <Button onClick={() => onSend({ ...request, invitedIds: check.freeIds })}>{t('screens.schedule.goWith', { names: firstNames(content, check.freeIds) })}</Button>
          )}
          <Button onClick={() => setStuck(undefined)}>{t('screens.schedule.back')}</Button>
        </div>
      </Dialog>
    )
  })()

  return (
    <>
    <ScheduleDialog
      content={content}
      state={state}
      withIds={contactIds}
      pick={MAX_INVITED}
      onClose={onClose}
      onSchedule={(scheduled) => {
        const request: GroupPlanRequest = { invitedIds: scheduled.loveInterestIds, title: scheduled.title, locationId: scheduled.locationId, time: scheduled.time, hours: scheduled.hours }
        const check = checkGroupPlan(content, state, request)
        if (check.ok) onSend(request)
        else setStuck({ request, check })
      }}
    />
    {asked}
    </>
  )
}
