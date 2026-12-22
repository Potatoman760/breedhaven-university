import { z } from 'zod'
import { t } from '../i18n'

/** The player's six abilities. Classes mostly raise the last three; the rest come from how free time is spent. */
export const STATS = ['strength', 'dexterity', 'endurance', 'intelligence', 'charisma', 'wisdom'] as const
export const StatSchema = z.enum(STATS)
export type Stat = z.infer<typeof StatSchema>

/** Three-letter labels for tight spaces. */
export const STAT_LABELS: Record<Stat, string> = {
  get strength() { return t('game.stats.strengthShort') },
  get dexterity() { return t('game.stats.dexterityShort') },
  get endurance() { return t('game.stats.enduranceShort') },
  get intelligence() { return t('game.stats.intelligenceShort') },
  get charisma() { return t('game.stats.charismaShort') },
  get wisdom() { return t('game.stats.wisdomShort') }
}

/** Each ability's name, as it is shown. */
export const STAT_NAMES: Record<Stat, string> = {
  get strength() { return t('game.stats.strength') },
  get dexterity() { return t('game.stats.dexterity') },
  get endurance() { return t('game.stats.endurance') },
  get intelligence() { return t('game.stats.intelligence') },
  get charisma() { return t('game.stats.charisma') },
  get wisdom() { return t('game.stats.wisdom') }
}

/** Why one he invited to a plan of his said no: she barely knows him, she is upset with him, or one she cannot stand said yes. */
export const DECLINE_REASONS = ['stranger', 'upset', 'enemies'] as const

/** A plan he put to some of them in a group chat of his own, and how each answered. */
export const GroupPlanSchema = z.object({
  title: z.string(),
  locationId: z.string(),
  time: z.number().int().min(0),
  hours: z.number().int().min(1),
  /** Those who said yes. The plan on his calendar is with them; with none, there is none. */
  comingIds: z.array(z.string()),
  /** Those who said no, each with why: for `enemies`, the one she would not go with. */
  declined: z.array(z.object({ id: z.string(), why: z.enum(DECLINE_REASONS), otherId: z.string().optional() })),
  /** The plan it put on his calendar, by its id. */
  appointmentId: z.string().optional()
})
export type GroupPlan = z.infer<typeof GroupPlanSchema>

/** A note sent between the player and a love interest by the intercampus courier. */
export const CourierNoteSchema = z.object({
  from: z.enum(['player', 'them']),
  /** In a group chat, which of them said it. */
  speakerId: z.string().optional(),
  text: z.string(),
  /** A picture sent with it: a selfie he asked her for. Its path in the content. */
  image: z.string().optional(),
  /** Game time (hours since start) at which it was sent. */
  time: z.number().int().min(0),
  /** A plan the love interest suggests in this note. */
  proposal: z
    .object({
      loveInterestId: z.string(),
      companionIds: z.array(z.string()).default([]),
      title: z.string(),
      time: z.number().int().min(0),
      hours: z.number().int().min(1),
      locationId: z.string(),
      story: z.string().optional()
    })
    .optional(),
  /**
   * Something other than a meeting that this note offers him: a house, to take or leave (what he said to it is
   * `answer`), or the way down below, already on his calendar and shown with it.
   */
  offer: z.enum(['housing', 'below']).optional(),
  /** What became of the proposal: lapsed means its time passed or filled up before an answer; cancelled, that he accepted and then called it off. */
  answer: z.enum(['accepted', 'declined', 'lapsed', 'cancelled']).optional(),
  /** False for a note from them the player hasn't opened yet. */
  read: z.boolean().default(true)
})
export type CourierNote = z.infer<typeof CourierNoteSchema>
