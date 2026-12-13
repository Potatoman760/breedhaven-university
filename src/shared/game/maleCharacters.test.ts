import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadContentPack } from '../../main/content/loader'
import { LoveInterestSchema } from '../model'
import { meetingNow } from './courses'
import { npcLocation, sceneExtras, talkToNpc, withNpc } from './npcs'
import { personalise, playableCast } from './personalise'
import { buildCharacterPrompt } from './prompt'
import { relationBetween } from './rapport'
import { candidates } from './social'
import { createInitialState, withRecurringCast } from './state'

const content = personalise(loadContentPack(join(process.cwd(), 'content', 'default')), 'Pat')
const trevor = content.npcs.find((npc) => npc.id === 'trevor')!
const state = createInitialState(content, 'Pat')

describe('recurring male characters', () => {
  it('knows the player from the start and remains platonic even at maximum social closeness', () => {
    expect(trevor.male?.sire).toBe(false)
    expect(trevor.bio).toContain('Pat six years ago')
    expect(state.met).toContain('trevor')
    expect(state.contacts).toContain('trevor')
    expect(state.relationships.trevor).toBeUndefined()
    expect(relationBetween(state, 'tamsin', 'trevor')).toBe('friends')
    const events = candidates(content, { ...state, relationships: { tamsin: state.relationships.tamsin }, ties: { 'tamsin|trevor': 100 } }).filter((event) => event.ids.includes('trevor'))
    expect(events.some((event) => event.kind === 'outing')).toBe(true)
    expect(events.every((event) => ['friendship', 'feud', 'falling-out', 'peace', 'outing'].includes(event.kind))).toBe(true)
  })

  it('uses the class roll even after time advances and keeps the timetable intact when disabled', () => {
    const courses = state.courses.filter((course) => course.studentIds.includes('trevor'))
    expect(courses).toHaveLength(2)
    const [course] = courses
    const time = Array.from({ length: 24 * 21 }, (_, i) => i).find((time) => meetingNow(content, { ...state, time }, course))
    expect(time).toBeDefined()
    expect(npcLocation(content, { ...state, time: time! }, trevor)).toBe(course.locationId)
    const lesson = { courseId: course.id, course: course.title, speaker: course.professor, about: '' }
    expect(sceneExtras(content, state, { npc: false, lesson })).toContain(trevor)
    const off = playableCast(content, false)
    const hidden = withRecurringCast(state, off)
    expect(off.npcs.some((npc) => npc.male)).toBe(false)
    expect(off.npcs.some((npc) => npc.id === 'jax')).toBe(true)
    expect(hidden.courses.some((c) => c.studentIds.includes('trevor'))).toBe(false)
    expect(withRecurringCast(hidden, content).courses).toEqual(state.courses)
    expect(candidates(off, hidden).some((event) => event.ids.includes('trevor'))).toBe(false)
  })

  it('advances authored conversations and recalls previous discussions without romance meters', () => {
    const time = Array.from({ length: 24 }, (_, i) => i).find((time) => npcLocation(content, { ...state, time }, trevor) === 'commons')!
    const first = talkToNpc(content, { ...state, time, locationId: 'commons' }, 'trevor')
    const next = talkToNpc(content, { ...first.state, time }, 'trevor')
    expect(first.scene.beats[0].direction).toContain('pocket recorder')
    expect(next.scene.beats[0].direction).toContain('borrowed mic')
    const prompt = buildCharacterPrompt({
      content: withNpc(content, 'trevor'), state: { ...next.state, memories: { trevor: [{ time, summary: 'We picked a title.', level: 'normal' }] } },
      loveInterestId: 'trevor', sceneBeats: next.scene.beats, npc: { role: trevor.role, knowledge: [] }
    })
    expect(prompt).toContain('We picked a title.')
    expect(prompt).toContain('non-sire')
    expect(prompt).toContain('borrowed mic')
    expect(prompt).not.toContain('Your relationship with Pat')
  })

  it('rejects romance roles and adult animation slots in imported characters', () => {
    expect(LoveInterestSchema.safeParse({ ...trevor, kind: 'student' }).success).toBe(false)
    expect(LoveInterestSchema.safeParse({ ...trevor, animations: [{ id: 'pose', name: 'Pose', clip: 'a.mp4' }] }).success).toBe(false)
    expect(LoveInterestSchema.safeParse({ ...trevor, tonedAnimations: { dark: [{ id: 'pose', name: 'Pose', image: 'a.png' }] } }).success).toBe(false)
  })
})
