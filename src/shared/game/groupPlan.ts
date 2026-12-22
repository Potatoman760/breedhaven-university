import { MAX_SCENE_CAST, type ContentPack, type GameState, type GroupPlan } from '../model'
import { acceptProposal, describeWhen, planObstacles, schedulePlan } from './appointments'
import { addGroupNote, startGroupChat } from './courier'
import { moodOf } from './moods'
import { relationBetween } from './rapport'
import { stageFor, stageRank } from './relationships'
import { t } from '../i18n'

/**
 * A plan he makes from his phone and puts to some of the women whose Bloomr he has, in a group chat of its own. Who
 * comes is the game's to say, not the LLM's: each says yes unless she barely knows him, is upset with him, or one she
 * cannot stand has already said yes. What they write in the chat is asked of the LLM afterwards, told how each answered.
 */

/** As many as a group scene holds. */
export const MAX_INVITED = MAX_SCENE_CAST

// What a group chat for a plan of his is called before its number.
export const PLAN_CHAT = 'plan:'

export interface GroupPlanRequest {
  invitedIds: string[]
  title: string
  locationId: string
  time: number
  hours: number
}

export type GroupPlanCheck =
  | { ok: true }
  | {
      ok: false
      /** What stops it whoever comes: the hour, the place, his own calendar. */
      mine: string[]
      /** Those invited who have something on then, each with what. */
      busy: { id: string; reasons: string[] }[]
      /** The nearest time after it when everyone invited can, if there is one in the next two weeks. */
      movedTo?: number
      /** Those who can at the time he asked, when only some of them can and nothing else is in the way. */
      freeIds: string[]
    }

/** Whether the plan can go to them as he made it, and if not, what is in the way and what he can do instead. */
export function checkGroupPlan(content: ContentPack, state: GameState, request: GroupPlanRequest): GroupPlanCheck {
  const invited = request.invitedIds.slice(0, MAX_INVITED)
  const { mine, theirs } = planObstacles(content, state, { locationId: request.locationId, hours: request.hours, loveInterestIds: invited }, request.time)
  const busy = invited.filter((id) => theirs[id]).map((id) => ({ id, reasons: theirs[id] }))
  if (mine.length === 0 && busy.length === 0) return { ok: true }
  const moved = schedulePlan(content, state, { loveInterestIds: invited, title: request.title, locationId: request.locationId, time: request.time, hours: request.hours })
  const freeIds = mine.length === 0 ? invited.filter((id) => !theirs[id]) : []
  return { ok: false, mine, busy, movedTo: 'proposal' in moved ? moved.proposal.time : undefined, freeIds }
}

/** Upset with him: hurt or angry over something that was about him, a quarrel over him or word of what he did. */
function upsetWithHim(content: ContentPack, state: GameState, id: string): boolean {
  const mood = moodOf(content, state, id)
  return mood !== undefined && (mood.mood === 'angry' || mood.mood === 'hurt') && (mood.happening.overPlayer === true || mood.happening.kind === 'gossip')
}

/**
 * How each of them answers: taken fondest of him first, so that of two who cannot stand each other it is the one who
 * likes him less who stays away.
 */
export function answersTo(content: ContentPack, state: GameState, invitedIds: string[]): Pick<GroupPlan, 'comingIds' | 'declined'> {
  const fondness = (id: string) => state.relationships[id]?.affection ?? 0
  const order = [...invitedIds].sort((a, b) => fondness(b) - fondness(a))
  const comingIds: string[] = []
  const declined: GroupPlan['declined'] = []
  for (const id of order) {
    const stage = stageFor(content.relationships, fondness(id))
    const enemy = comingIds.find((other) => relationBetween(state, id, other) === 'enemies')
    if (stageRank(content.relationships, stage.id) === 0) declined.push({ id, why: 'stranger' })
    else if (upsetWithHim(content, state, id)) declined.push({ id, why: 'upset' })
    else if (enemy) declined.push({ id, why: 'enemies', otherId: enemy })
    else comingIds.push(id)
  }
  return { comingIds, declined }
}

/**
 * Sends the plan: a group chat named for it with those invited in it and his invitation, and the plan on his calendar
 * with whoever said yes, the fondest of him leading it. With nobody saying yes there is no plan, only the chat.
 */
export function sendGroupPlan(content: ContentPack, state: GameState, request: GroupPlanRequest): { state: GameState; chatId: string } {
  const invited = [...new Set(request.invitedIds)].slice(0, MAX_INVITED)
  const title = request.title.trim() || t('game.appointments.meetUp')
  const answers = answersTo(content, state, invited)
  let booked = state
  let appointmentId: string | undefined
  if (answers.comingIds.length > 0) {
    const [loveInterestId, ...companionIds] = answers.comingIds
    booked = acceptProposal(state, { loveInterestId, companionIds, title, time: request.time, hours: request.hours, locationId: request.locationId })
    appointmentId = booked.appointments.find((plan) => !state.appointments.some((before) => before.id === plan.id))?.id
  }
  let n = 1
  while (booked.groupChats[`${PLAN_CHAT}${n}`]) n++
  const chatId = `${PLAN_CHAT}${n}`
  const plan: GroupPlan = { title, locationId: request.locationId, time: request.time, hours: request.hours, ...answers, appointmentId }
  const started = startGroupChat(booked, chatId, title, invited)
  const withPlan = { ...started, groupChats: { ...started.groupChats, [chatId]: { ...started.groupChats[chatId], plan } } }
  const place = content.locations.find((l) => l.id === request.locationId)?.name ?? request.locationId
  const text = t('game.groupPlan.invite', { title, place, when: describeWhen(content, request.time) })
  return { state: addGroupNote(withPlan, chatId, { from: 'player', text, read: true }), chatId }
}
