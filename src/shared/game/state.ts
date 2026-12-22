import { ExpeditionStateSchema, HousingStateSchema, type ContentPack, type GameState, type SkinTone } from '../model'
import { startingCourses, withMaleStudents } from './catalogue'
import { assignRapport, setRelation } from './rapport'

export function createInitialState(
  content: ContentPack,
  playerName?: string,
  weatherSeed = 0,
  /** The stats he rolled for himself. Left out, he has the content's own. */
  stats?: Record<string, number>,
  /** What the player added to who he is when the game began. */
  about = '',
  /** His skin tone. Left out, the content's own. */
  skinTone?: SkinTone
): GameState {
  const { player, locationId } = content.newGame
  // Those he knows already: met, and able to be messaged, from the first day.
  const known = [...content.loveInterests.filter((li) => li.startsAt), ...content.npcs.filter((npc) => npc.male?.known)].map((li) => li.id)
  return {
    time: 0,
    weatherSeed,
    locationId,
    player: { ...player, name: playerName?.trim() || player.name, stats: stats ? { ...player.stats, ...stats } : player.stats, about: about.trim(), ...(skinTone !== undefined && { skinTone }) },
    relationships: Object.fromEntries(
      content.loveInterests.map((li) => [li.id, li.startsAt ? { ...li.startsAt } : { affection: 0, trust: 0, desire: 0 }])
    ),
    flags: {},
    unlockedCodexIds: [],
    memories: {},
    globalMemories: [],
    appointments: [],
    courses: startingCourses(content),
    enrolment: null,
    attendance: {},
    societies: [],
    societyMeetings: [],
    training: {},
    trainedOn: { day: -1, points: {} },
    coursePoints: {},
    grades: {},
    inventory: {},
    pregnancies: {},
    children: [],
    orientationStep: 0,
    bonds: [],
    ties: {},
    rapport: assignRapport(content, weatherSeed),
    seenTogether: [],
    revealed: {},
    courier: {},
    groupChats: {},
    job: null,
    formerJobs: [],
    quitJobs: [],
    met: known,
    contacts: [...known],
    courierDay: -1,
    feed: [],
    feedDay: -1,
    inOwnRoom: false,
    eventGoers: {},
    partsAttended: [],
    trips: {},
    timesIntimate: {},
    skillsTold: [],
    boons: [],
    abilityUsed: {},
    offBirthControl: [],
    threesomes: 0,
    feedPlans: [],
    feedSeen: -1,
    news: [],
    newsDay: -1,
    newsSeen: -1,
    newsReported: [],
    newsQueue: [],
    canonDay: -1,
    canonFired: {},
    canonChanges: {},
    dramaDay: -1,
    socialDay: -1,
    happenings: [],
    dayOutfits: { day: -1, worn: {} },
    events: [],
    housing: HousingStateSchema.parse({}),
    expedition: ExpeditionStateSchema.parse({})
  }
}

/**
 * Gives a loaded save a fresh relationship with any love interest it has not met: one
 * added in the character editor since the game was started.
 */
export function reconcileState(state: GameState, content: ContentPack): GameState {
  const active = withRecurringCast(state, content)
  return { ...active, relationships: { ...createInitialState(content).relationships, ...state.relationships } }
}

export function withRecurringCast(state: GameState, content: ContentPack): GameState {
  let next = { ...state, courses: withMaleStudents(content, state.courses) }
  const people = [...content.loveInterests, ...content.npcs.filter((npc) => npc.male)]
  for (const npc of content.npcs) {
    if (!npc.male) continue
    if (npc.male.known && !next.met.includes(npc.id)) next = { ...next, met: [...next.met, npc.id], contacts: [...new Set([...next.contacts, npc.id])] }
    if (state.rapport[npc.id]) continue
    if (!next.rapport[npc.id]) next = { ...next, rapport: { ...next.rapport, [npc.id]: { friends: [], enemies: [], lovers: [] } } }
    for (const other of people) {
      if (npc.friends.includes(other.id) || other.friends.includes(npc.id)) next = setRelation(next, npc.id, other.id, 'friends')
      if (npc.enemies.includes(other.id) || other.enemies.includes(npc.id)) next = setRelation(next, npc.id, other.id, 'enemies')
    }
  }
  return next
}
