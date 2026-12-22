import { MAX_SCENE_CAST, type Appointment, type ContentPack, type GameState, type Proposal } from '../model'
import type { PerformCheck } from './activities'
import { formatDate, formatTime, isGameOver, toDate } from './calendar'
import { busyWith } from './freeTime'
import { firstNames } from './scene'
import { isOpen } from './schedule'
import { t } from '../i18n'

// Plans are made for these hours of the day, and no further ahead than this.
const EARLIEST_HOUR = 8
const LATEST_END_HOUR = 22
const SEARCH_DAYS = 14
// How long a planned meeting lasts.
const MEETING_HOURS = 2

/** "Thursday, 4 Bloomtide at 13:00" */
export function describeWhen(content: ContentPack, time: number): string {
  const date = toDate(content.calendar, time)
  return t('game.appointments.when', { date: formatDate(date), time: formatTime(date) })
}

/** How a plan is marked as more than an ordinary one, where it is shown: her story beat, the house, the way down. */
export type PlanMark = 'story' | 'house' | 'below'

export function planMark(plan: Pick<Proposal, 'story'> & { kind?: string }): PlanMark | undefined {
  return plan.story !== undefined ? 'story' : plan.kind === 'viewing' ? 'house' : plan.kind === 'below' ? 'below' : undefined
}

/** Everyone a plan is with: whoever suggested it, then the others. */
export function attendees(plan: Pick<Proposal, 'loveInterestId' | 'companionIds'>): string[] {
  return [plan.loveInterestId, ...plan.companionIds]
}

/** Whether the player and every one of the love interests are free for those hours: nothing on his calendar he is held to, nor on theirs (`busyWith`). */
export function allFree(
  content: ContentPack,
  state: GameState,
  loveInterestIds: string[],
  time: number,
  hours: number
): boolean {
  return busyWith(content, state, loveInterestIds, time, hours).length === 0
}

export interface MeetingRequest {
  /** What the two would do, in a few words. */
  activity: string
  /** A location id. */
  place: string
  /** How soon: "today", "tomorrow", "later this week", "the weekend" or "next week". */
  earliest?: string
  /** A day of the week by name, when only that day will do. */
  weekday?: string
  /** A period name or id, e.g. "afternoon". */
  timeOfDay?: string
  /** Ids of other love interests to bring along, up to two. */
  with?: string[]
  /** Others are there to hear it: who is to suggest it is said by name, and not as "you". */
  named?: boolean
}

/** The others asked along who exist, without the proposer or repeats, up to the scene limit. */
function companionsOf(content: ContentPack, loveInterestId: string, request: MeetingRequest): string[] {
  const known = (request.with ?? [])
    .map((asked) => content.loveInterests.find((li) => li.id.toLowerCase() === asked.trim().toLowerCase())?.id)
    .filter((id): id is string => id !== undefined && id !== loveInterestId)
  return [...new Set(known)].slice(0, MAX_SCENE_CAST - 1)
}

/**
 * Finds the first time the player, a love interest and anyone else asked along can meet: all free, the place
 * open throughout, at a civil hour, and matching any preference for how soon and what
 * time of day. Returns undefined if nothing fits in the next two weeks. With `free` false, whether they are free
 * is not asked: the first time that fits what was asked, taken or not.
 */
export function findMeetingTime(
  content: ContentPack,
  state: GameState,
  loveInterestId: string,
  request: MeetingRequest,
  free = true
): number | undefined {
  const { calendar } = content
  const location = content.locations.find((l) => l.id === request.place)
  if (!location) return undefined

  const today = toDate(calendar, state.time).dayIndex
  const wanted = request.earliest?.toLowerCase() ?? ''
  const classDays = content.coursework?.weekdays ?? []
  const weekend = wanted.includes('weekend')
  // "Next week" is from the day the next week begins, whatever day of this one it is.
  const week = calendar.weekdays.length
  const untilNextWeek = week - ((((calendar.startWeekday + today) % week) + week) % week)
  const minDay = today + (wanted.includes('next week') ? untilNextWeek : wanted.includes('tomorrow') ? 1 : wanted.includes('later') ? 2 : weekend ? 1 : 0)
  // A day of the week asked for by name: only that day will do.
  const onDay = calendar.weekdays.find((name) => name.toLowerCase() === request.weekday?.trim().toLowerCase())
  const period = request.timeOfDay?.toLowerCase()
  const everyone = [loveInterestId, ...companionsOf(content, loveInterestId, request)]

  for (let time = state.time + 1; time <= state.time + SEARCH_DAYS * calendar.hoursPerDay; time++) {
    if (isGameOver(calendar, time)) return undefined
    const date = toDate(calendar, time)
    if (date.dayIndex < minDay) continue
    if (weekend && classDays.includes(date.weekday)) continue
    if (onDay && date.weekday !== onDay) continue
    const latestEnd = Math.min(LATEST_END_HOUR, calendar.hoursPerDay)
    if (date.hour < EARLIEST_HOUR || date.hour + MEETING_HOURS > latestEnd) continue
    if (period && date.period.id.toLowerCase() !== period && date.period.name.toLowerCase() !== period) continue
    if (!isOpen(location, date.hour) || !isOpen(location, date.hour + MEETING_HOURS - 1)) continue
    if (free && !allFree(content, state, everyone, time, MEETING_HOURS)) continue
    return time
  }
  return undefined
}

/**
 * The scheduling tool the LLM calls when a character wants to meet the player later.
 * It picks the time; the character then suggests it in their own words. Returns what to
 * tell the LLM, and the proposal for the player to accept if a time was found.
 */
export function proposeMeeting(
  content: ContentPack,
  state: GameState,
  loveInterestId: string,
  request: MeetingRequest
): { proposal?: Proposal; message: string } {
  const location = content.locations.find((l) => l.id === request.place)
  if (!location) {
    const known = content.locations.map((l) => l.id).join(', ')
    return { message: t('game.appointments.noPlace', { place: request.place, known }) }
  }
  const companionIds = companionsOf(content, loveInterestId, request)
  const unknown = (request.with ?? []).filter(
    (asked) => !content.loveInterests.some((li) => li.id.toLowerCase() === asked.trim().toLowerCase())
  )
  if (unknown.length > 0) {
    const known = content.loveInterests.filter((li) => li.id !== loveInterestId).map((li) => li.id)
    return { message: t('game.appointments.nobody', { names: unknown.join('", "'), known: known.join(', ') }) }
  }
  const group = companionIds.length > 0
  const everyone = [loveInterestId, ...companionIds]
  // A plan she has with him already, so that one is not made twice, nor taken for something else that is in the way.
  const already = upcomingAppointments(state).filter((plan) => plan.kind === undefined && attendees(plan).includes(loveInterestId))
  // One there already is that plan, talked of again: nothing is offered for it, or a second would be booked at the next free time.
  const same = already.find((plan) => plan.locationId === location.id)
  if (same) return { message: t('game.appointments.same', { player: state.player.name, title: same.title, when: describeWhen(content, same.time), place: location.name }) }
  const time = findMeetingTime(content, state, loveInterestId, request)
  // A time that fits what was asked and was passed over is said, with what is in the way, so that nobody makes up why.
  const asked = findMeetingTime(content, state, loveInterestId, request, false)
  const taken =
    asked !== undefined && asked !== time
      ? t('game.appointments.taken', { when: describeWhen(content, asked), busy: busyWith(content, state, everyone, asked, MEETING_HOURS).join('; ') })
      : ''
  const booked =
    already.length > 0
      ? t('game.appointments.booked', { player: state.player.name, plans: already.map((plan) => t('game.appointments.bookedPlan', { title: plan.title, when: describeWhen(content, plan.time) })).join('; ') })
      : ''
  const note = booked + taken
  if (time === undefined) {
    return {
      message:
        note +
        t('game.appointments.noTime', { group, place: location.name })
    }
  }
  const title = request.activity.trim() || t('game.appointments.meetUp')
  // How far off it is, said outright, so that a time found for today is not spoken of as next week.
  const inDays = toDate(content.calendar, time).dayIndex - toDate(content.calendar, state.time).dayIndex
  const off = t('game.appointments.off', { days: inDays })
  return {
    proposal: { loveInterestId, companionIds, title, time, hours: MEETING_HOURS, locationId: location.id },
    message:
      note +
      t(request.named ? 'game.appointments.foundFor' : 'game.appointments.found', {
        group,
        who: firstNames(content, [loveInterestId]),
        player: state.player.name,
        names: firstNames(content, companionIds),
        when: describeWhen(content, time),
        off,
        place: location.name,
        earliest: 'earliest',
        weekday: 'weekday'
      })
  }
}

/** A plan the player puts to those in a scene himself, with no LLM asked to make it. */
export interface ScheduleRequest {
  /** Who it is with: the first is the one who answers for it. */
  loveInterestIds: string[]
  title: string
  locationId: string
  time: number
  hours: number
}

/** The hours of the day a plan can start at, for one that lasts so long: the same civil hours the LLM's plans keep. */
export function scheduleHours(content: ContentPack, hours: number): number[] {
  const latestEnd = Math.min(LATEST_END_HOUR, content.calendar.hoursPerDay)
  return Array.from({ length: Math.max(0, latestEnd - hours - EARLIEST_HOUR + 1) }, (_, i) => EARLIEST_HOUR + i)
}

/** The days a plan can be made for: today and the fortnight after, as game time at their midnight, while the year lasts. */
export function scheduleDays(content: ContentPack, state: GameState): number[] {
  const { calendar } = content
  const today = toDate(calendar, state.time).dayIndex
  return Array.from({ length: SEARCH_DAYS + 1 }, (_, i) => (today + i) * calendar.hoursPerDay - calendar.start.hour).filter((midnight) => !isGameOver(calendar, Math.max(0, midnight)))
}

/**
 * What is in the way of a plan at a time, split as a plan from his phone needs it: what stops it whoever comes (`mine`:
 * the hour gone or not civil, the place shut, his own calendar) and what keeps each of them (`theirs`, by id, only those
 * with something).
 */
export function planObstacles(
  content: ContentPack,
  state: GameState,
  plan: { locationId: string; hours: number; loveInterestIds: string[] },
  time: number
): { mine: string[]; theirs: Record<string, string[]> } {
  const { calendar } = content
  const location = content.locations.find((l) => l.id === plan.locationId)
  const { hour } = toDate(calendar, time)
  const latestEnd = Math.min(LATEST_END_HOUR, calendar.hoursPerDay)
  const his = busyWith(content, state, [], time, plan.hours)
  const mine = [
    ...(time <= state.time ? [t('game.appointments.past')] : []),
    ...(hour < EARLIEST_HOUR || hour + plan.hours > latestEnd ? [t('game.appointments.lateHour')] : []),
    ...(!location || (isOpen(location, hour) && isOpen(location, hour + plan.hours - 1)) ? [] : [t('game.appointments.closed', { place: location.name })]),
    ...his
  ]
  const theirs: Record<string, string[]> = {}
  for (const id of plan.loveInterestIds) {
    const hers = busyWith(content, state, [id], time, plan.hours).filter((reason) => !his.includes(reason))
    if (hers.length > 0) theirs[id] = hers
  }
  return { mine, theirs }
}

/**
 * What comes of a plan he puts to them himself. When he and all of them are free then, and the place is open throughout,
 * it is theirs as he asked it (no `clash`). Otherwise it is moved to the nearest time after it that does fit, and `clash`
 * says what was in the way. With nothing in the next two weeks, `error` says so.
 */
export function schedulePlan(content: ContentPack, state: GameState, request: ScheduleRequest): { proposal: Proposal; clash?: string[] } | { error: string } {
  const { calendar } = content
  const location = content.locations.find((l) => l.id === request.locationId)
  const [loveInterestId, ...companionIds] = request.loveInterestIds
  if (!location || !loveInterestId) return { error: t('game.appointments.scheduleIncomplete') }
  const why = (time: number): string[] => {
    const { mine, theirs } = planObstacles(content, state, request, time)
    return [...new Set([...mine, ...Object.values(theirs).flat()])]
  }
  const plan = (time: number): Proposal => ({ loveInterestId, companionIds: companionIds.slice(0, MAX_SCENE_CAST - 1), title: request.title.trim() || t('game.appointments.meetUp'), time, hours: request.hours, locationId: location.id })
  const clash = why(request.time)
  if (clash.length === 0) return { proposal: plan(request.time) }
  for (let time = Math.max(request.time, state.time) + 1; time <= state.time + SEARCH_DAYS * calendar.hoursPerDay; time++) {
    if (isGameOver(calendar, time)) break
    if (why(time).length === 0) return { proposal: plan(time), clash }
  }
  return { error: t('game.appointments.scheduleNoTime', { place: location.name }) }
}

/** Puts an accepted proposal on the calendar. */
export function acceptProposal(state: GameState, proposal: Proposal): GameState {
  let n = 1
  while (state.appointments.some((a) => a.id === `plan-${n}`)) n++
  const appointments = [...state.appointments, { ...proposal, id: `plan-${n}` }]
  return { ...state, appointments: appointments.sort((a, b) => a.time - b.time) }
}

/** Plans that haven't finished yet, soonest first. */
export function upcomingAppointments(state: GameState): Appointment[] {
  return state.appointments.filter((a) => a.time + a.hours > state.time).sort((a, b) => a.time - b.time)
}

/** Plans whose time is now. */
export function appointmentsNow(state: GameState): Appointment[] {
  return state.appointments.filter((a) => a.time <= state.time && state.time < a.time + a.hours)
}

export function canKeep(content: ContentPack, state: GameState, appointmentId: string): PerformCheck {
  const appointment = state.appointments.find((a) => a.id === appointmentId)
  if (!appointment) return { ok: false, reasons: [t('game.appointments.noSuchPlan')] }
  const reasons: string[] = []
  if (!appointmentsNow(state).includes(appointment)) reasons.push(t('game.appointments.notYet'))
  if (state.locationId !== appointment.locationId) {
    const where = content.locations.find((l) => l.id === appointment.locationId)
    reasons.push(t('game.activities.goTo', { place: where?.name ?? appointment.locationId }))
  }
  return { ok: reasons.length === 0, reasons }
}

/**
 * Turns up for a plan: it comes off the calendar, everyone there thinks better of the
 * player for keeping their word, and the clock moves to the end of the meeting.
 */
export function keepAppointment(
  content: ContentPack,
  state: GameState,
  appointmentId: string
): { state: GameState; appointment: Appointment } {
  const check = canKeep(content, state, appointmentId)
  if (!check.ok) throw new Error(`Cannot keep "${appointmentId}": ${check.reasons.join('; ')}`)
  const appointment = state.appointments.find((a) => a.id === appointmentId)!
  // What keeping it is worth to whoever turned up is settled by the scene itself.
  const after = state
  return {
    appointment,
    state: {
      ...after,
      time: appointment.time + appointment.hours,
      appointments: after.appointments.filter((a) => a.id !== appointmentId)
    }
  }
}
