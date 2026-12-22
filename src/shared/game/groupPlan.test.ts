import { describe, expect, it } from 'vitest'
import { validateContentPack, type GameState } from '../model'
import { scheduleDays } from './appointments'
import { answersTo, checkGroupPlan, sendGroupPlan } from './groupPlan'
import { buildMomentPrompt } from './momentLines'
import { createInitialState } from './state'
import { rawFixture } from './testFixture'

const raw = rawFixture()
const [ana] = raw.loveInterests
const content = validateContentPack({
  ...raw,
  loveInterests: [...raw.loveInterests, { ...ana, id: 'bea', name: 'Bea Stone' }, { ...ana, id: 'cee', name: 'Cee Moss' }]
})
const feels = (affection: number) => ({ affection, trust: 30, desire: 30 })
const nothing = { friends: [], enemies: [], lovers: [] }
const enemiesOf = (id: string) => ({ friends: [], enemies: [id], lovers: [] })
const initial = createInitialState(content)
const start: GameState = {
  ...initial,
  met: ['ana', 'bea', 'cee'],
  contacts: ['ana', 'bea', 'cee'],
  relationships: { ana: feels(50), bea: feels(40), cee: feels(30) },
  rapport: { ana: nothing, bea: nothing, cee: nothing }
}
// Ten in the morning tomorrow, at the Shop, which keeps 05:00 to 15:00.
const tomorrow = scheduleDays(content, start)[1]
const plan = { invitedIds: ['cee', 'ana', 'bea'], title: 'Lunch', locationId: 'shop', time: tomorrow + 10, hours: 2 }

describe('a plan he makes from his phone', () => {
  it('goes as he made it when everyone can, and is moved or cut down when not', () => {
    expect(checkGroupPlan(content, start, plan)).toEqual({ ok: true })
    // The Shop is shut by four: nothing to cut down, only the nearest time all can.
    const late = checkGroupPlan(content, start, { ...plan, time: tomorrow + 16 })
    expect(late.ok).toBe(false)
    if (late.ok) return
    expect(late.mine).toContain('the Shop is closed then')
    expect(late.freeIds).toEqual([])
    expect(late.movedTo).toBeGreaterThan(tomorrow + 16)
  })

  it('is said yes to by each, fondest first, unless she barely knows him, is upset with him, or her enemy is coming', () => {
    expect(answersTo(content, start, plan.invitedIds)).toEqual({ comingIds: ['ana', 'bea', 'cee'], declined: [] })
    // A stranger to him says no.
    const strange = { ...start, relationships: { ...start.relationships, cee: feels(2) } }
    expect(answersTo(content, strange, plan.invitedIds).declined).toEqual([{ id: 'cee', why: 'stranger' }])
    // Of two enemies, the one less fond of him stays away.
    const feuding = { ...start, rapport: { ...start.rapport, ana: enemiesOf('bea'), bea: enemiesOf('ana') } }
    expect(answersTo(content, feuding, plan.invitedIds)).toEqual({ comingIds: ['ana', 'cee'], declined: [{ id: 'bea', why: 'enemies', otherId: 'ana' }] })
    // Told yesterday that he has been with the teller behind her back.
    const day = Math.floor(start.time / content.calendar.hoursPerDay)
    const betrayed: GameState = {
      ...start,
      happenings: [{ id: 'h1', kind: 'gossip', tone: 'betrayal', day, time: start.time, ids: ['cee', 'ana'], overPlayer: true, account: '', written: false, heard: false }]
    }
    expect(answersTo(content, betrayed, plan.invitedIds).declined).toEqual([{ id: 'ana', why: 'upset' }])
  })

  it('puts the plan on his calendar with whoever said yes, in a group chat of its own with everyone invited', () => {
    const feuding = { ...start, rapport: { ...start.rapport, ana: enemiesOf('bea'), bea: enemiesOf('ana') } }
    const { state, chatId } = sendGroupPlan(content, feuding, plan)
    expect(chatId).toBe('plan:1')
    expect(state.appointments).toEqual([expect.objectContaining({ loveInterestId: 'ana', companionIds: ['cee'], title: 'Lunch', locationId: 'shop', time: plan.time, hours: 2 })])
    const chat = state.groupChats[chatId]
    expect(chat).toMatchObject({ name: 'Lunch', memberIds: ['cee', 'ana', 'bea'], plan: { comingIds: ['ana', 'cee'], appointmentId: state.appointments[0].id } })
    expect(chat.notes).toEqual([expect.objectContaining({ from: 'player', read: true })])
    expect(chat.notes[0].text).toMatch(/^Lunch at the Shop, .*Who's in\?$/)
    // A second is a chat of its own.
    expect(sendGroupPlan(content, state, plan).chatId).toBe('plan:2')
  })

  it('with nobody saying yes, puts nothing on his calendar', () => {
    const cold = { ...start, relationships: { ana: feels(1), bea: feels(1), cee: feels(1) } }
    const { state, chatId } = sendGroupPlan(content, cold, plan)
    expect(state.appointments).toEqual([])
    expect(state.groupChats[chatId].plan?.declined.map((no) => no.why)).toEqual(['stranger', 'stranger', 'stranger'])
  })

  it('tells whoever writes their answers how each answered, which stands', () => {
    const feuding = { ...start, rapport: { ...start.rapport, ana: enemiesOf('bea'), bea: enemiesOf('ana') } }
    const { state, chatId } = sendGroupPlan(content, feuding, plan)
    const { system, user } = buildMomentPrompt(content, state, plan.invitedIds, 'plan-invited', [], undefined, state.groupChats[chatId].plan)
    expect(system).toContain('to Lunch at the Shop')
    expect(user).toContain('- Ana is coming.')
    expect(user).toContain('- Bea is not coming: she will not go anywhere Ana is going.')
  })
})
