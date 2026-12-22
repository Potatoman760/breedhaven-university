import { BANTER_MOMENTS, type BanterLine } from './game/banter'
import { MOMENTS } from './game/momentLines'
import type { CoursePick } from './game/coursePick'
import type { WrittenHappening } from './game/social'
import type { Relation } from './game/rapport'
import { z } from 'zod'
import { NewsPlanSchema, type LoveInterest, type Major, type NewsSource } from './model'
import type { MajorIdea } from './game/draftMajor'
import type { Card } from './game/sillyCard'
import type { PackPreview, PackSelection } from './packs'
import type { Listing, ListingPage, ListingQuery, ListingText, Me, Rated, ReportedPage, ShareCard } from './community'
import type { AchievementId } from './game/achievements'
import type { ComfyBundle, ComfyBundleCheck, ComfyDownloadList, ComfySettings, ModelDownloadProgress, ModelDownloadResult, ComfyTestResult, GenerateArtRequest, GenerateArtResult, GenerateVideoRequest, WorkflowListResult } from './comfy'
import {
  GameStateSchema,
  PostPlanSchema,
  SceneSchema,
  type CalendarEvent,
  type ChatMessage,
  type ContentPack,
  type BondProposal,
  type DepartureFeeling,
  type Proposal
} from './model'
import type { EditorInfo, EditorResult, ImportAssetRequest, LookKind, OptimizedPicture } from './editor'
import type { Language, Messages } from './i18n'
import type { MemoryLevel, StandardActChange, StandardFaceChange } from './model'
import type { PostDraft } from './game/feed'
import type { Outing } from './game/outing'
import type { SceneLook } from './game/scene'
import type { RenameSaveRequest, SaveData, SaveRequest, SaveSummary, SlotId } from './saves'
import type {
  ListModelsRequest,
  ListModelsResponse,
  LlmProfileId,
  SettingsUpdate,
  SettingsView
} from './settings'

/** Sent for both chat turns and end-of-scene summaries. */
export const SceneRequestSchema = z.object({
  state: GameStateSchema,
  scene: SceneSchema
})
export type SceneRequest = z.infer<typeof SceneRequestSchema>

export interface ChatResponse {
  message: ChatMessage
  /** The system prompt the main process assembled for this turn, for debugging. */
  systemPrompt: string
  /** Which LLM answered. The NSFW one takes over when the Main LLM declines. */
  profileId: LlmProfileId
  /** The character brought the scene to a close with this reply. */
  sceneEnded: boolean
  /** Any change of outfit, expression or animation the character asked for. */
  look: SceneLook
  /** The same for the other love interests in the scene, by id: the face each was given, and any change of outfit. */
  looks: Record<string, { outfitId?: string; expression?: string }>
  /** A plan to meet later that the character has just suggested, for the player to accept or decline. */
  proposal?: Proposal
  /** The plan suggested earlier in the scene was agreed to in words, and is to be put in the calendar. */
  proposalAccepted?: boolean
  /** Where the character took the scene with the move tool: a location id, or `room-of-<love interest id>`. */
  moveTo?: string
  /** The characters set off with the player for the next thing on his timetable, which they are in too: the scene ends, and that is what comes next. */
  walkTo?: { withIds: string[] }
  /** Who said in this reply that she would be at an event, and which. */
  attending?: { eventId: string; ids: string[] }[]
  /** They went to sleep for the night where they were: the scene ends there, and once it is settled he wakes in the morning in the same place. */
  sleptOver?: boolean
  /** How comfortable each love interest said she was in this reply, by id. Kept on the scene for the LLM; never shown. */
  comfort: Record<string, { level: number; reason: string }>
  /** Love interests who gave the player their Bloomr in this reply. */
  contacts: string[]
  /** Love interests who left the scene in this reply, with how they felt and why. The scene goes on without them. */
  left?: { ids: string[]; feeling: DepartureFeeling; reason: string }
  /** Whole hours the character added with the time tool. */
  hours?: number
  /** Dice the character rolled while writing the reply, each as a line to show the player. */
  rolls: string[]
  /** Love interests the reply says could have conceived. The game decides whether they did. */
  seededIds: string[]
  /** Love interests who have said in the reply that they will stop taking what they take against the Bloom. */
  offControlIds: string[]
  /** A change to the relationship the character has just asked for, for the player to accept or decline. */
  bondProposal?: BondProposal
  /** Her voice in the reply, files in the pack to play as it arrives: a sound she makes. */
  voices: string[]
  /** A catch phrase she says in it, and the line she says it in: heard when that line is on screen. */
  phrase?: { file: string; line: string }
}

export interface SummarizeResponse {
  /** The memory each love interest in the scene keeps of it, by id. */
  memories: Record<string, string>
  /** How much each of those memories matters to her, by id. */
  levels: Record<string, MemoryLevel>
  /** How the scene changed what each love interest feels for the player, by id, and why. None for an NPC. */
  feelings: Record<string, { affection: number; trust: number; desire: number; reason: string }>
  /** The love interests who had sex with the player in the scene, by id. */
  intimate: string[]
  /** What the player found out about the love interests in the scene, as each one's summary told it. */
  revealed: { loveInterestId: string; factId: string }[]
  /** Pairs of love interests who became friends, enemies or neither over the scene. */
  rapport: { a: string; b: string; relation: Relation }[]
  /** What the player paid for in the scene and what it came to, when he paid for anything. */
  spending?: { amount: number; on: string }
  /** Set when the LLM could not be used for at least one of them, which then got the plain fallback note. */
  error?: string
  /** Those who got the plain fallback note, by id. */
  plainIds: string[]
}

export const GenerateEventsRequestSchema = z.object({ state: GameStateSchema })
export type GenerateEventsRequest = z.infer<typeof GenerateEventsRequestSchema>

export const PlanOutingRequestSchema = z.object({ state: GameStateSchema, text: z.string().min(1).max(500) })
export type PlanOutingRequest = z.infer<typeof PlanOutingRequestSchema>

export interface PlanOutingResponse {
  outing: Outing
  /** Set when the LLM could not be used and the outing was read off the player's words alone. */
  error?: string
}

/** What he says he wants of his term, for the LLM to choose his courses from. */
export const PickCoursesRequestSchema = z.object({ state: GameStateSchema, text: z.string().min(1).max(500) })
export type PickCoursesRequest = z.infer<typeof PickCoursesRequestSchema>

/** The game as a fight below begins, for the party's few words before it. */
export const BanterRequestSchema = z.object({ state: GameStateSchema, moment: z.enum(BANTER_MOMENTS).default('before') })
export type BanterRequest = z.input<typeof BanterRequestSchema>

export const MomentLinesRequestSchema = z.object({
  state: GameStateSchema,
  ids: z.array(z.string()).min(1).max(3),
  moment: z.enum(MOMENTS),
  history: z.array(z.object({ speaker: z.string(), text: z.string() })).default([]),
  /** For a moment of a trip: which, by its event's id. */
  tripId: z.string().optional(),
  /** For a group chat: which, by its id, so that one about a plan of his is told of the plan and how each answered. */
  chatId: z.string().optional()
})
export type MomentLinesRequest = z.input<typeof MomentLinesRequestSchema>

export interface BanterResponse {
  /** What was said, in order. None when the LLM could not be used, or said nothing that could be read. */
  lines: BanterLine[]
}

export const CourierRequestSchema = z.object({
  state: GameStateSchema,
  loveInterestId: z.string(),
  /** True for a note the love interest sends unprompted, inviting the player to something. */
  invite: z.boolean().default(false),
  /** True for a message she sends unprompted about whatever is on her mind, with no invitation needed. */
  note: z.boolean().default(false),
  /** News the love interest writes to tell, unprompted. Takes the place of an invitation. */
  news: z.string().max(600).optional()
})
export type CourierRequest = z.input<typeof CourierRequestSchema>

export interface CourierResponse {
  /** The note. Empty only for an invitation that could not be made at all. */
  text: string
  /** A plan the note suggests, for the player to accept or decline. */
  proposal?: Proposal
  /** Events she said in the note that she would be at. */
  attending?: { eventId: string; ids: string[] }[]
  /** Ids of the facts about herself that the note let out. */
  revealed?: string[]
  /** The shift the player's boss has accepted he will miss, when the note was to her and said so. */
  excused?: string
  error?: string
}

export const FeedRequestSchema = z.object({
  state: GameStateSchema,
  /** The posts planned for today. */
  plans: z.array(PostPlanSchema).min(1).max(12)
})
export type FeedRequest = z.input<typeof FeedRequestSchema>

export interface FeedResponse {
  /** The day's posts with their captions written, earliest first, each still to have its selfie drawn. */
  drafts: PostDraft[]
  /** Why there are none: the Main LLM or ComfyUI is not set up, or the LLM could not be reached. */
  error?: string
  /** Why there are fewer than were planned, when some were written and some were not. */
  shortfall?: string
}

export const FeedPictureRequestSchema = z.object({
  authorId: z.string(),
  /** What the file is called, before a number is added to keep it from replacing another. */
  name: z.string().max(64),
  prompt: z.string().max(8000)
})
export type FeedPictureRequest = z.input<typeof FeedPictureRequestSchema>

/** A picture the player took in a scene: its caption and its path in the content, or why there is none. */
export interface ScenePhotoResponse {
  text?: string
  image?: string
  /** What each of those in it said under it, posted with it. */
  comments?: { authorId: string; text: string }[]
  error?: string
}

// `request`: what she is asked, as the player wrote it over the game's, where he did.
export const SelfieRequestSchema = z.object({ state: GameStateSchema, loveInterestId: z.string(), request: z.string().optional() })
export type SelfieRequest = z.input<typeof SelfieRequestSchema>

/** A selfie he asked for in his DMs: what she sent with it and its path in the content, or why there is none. */
export interface SelfieResponse {
  text?: string
  image?: string
  error?: string
}

// The day's news story to write: the game, and the plan made for the day.
export const NewsRequestSchema = z.object({ state: GameStateSchema, plan: NewsPlanSchema })
export type NewsRequest = z.input<typeof NewsRequestSchema>

/** The day's story as written, where it came from, and what to draw with it; or why there is none. */
export interface NewsResponse {
  written?: { headline: string; summary: string; picture: string }
  source?: NewsSource
  error?: string
}

/** A happening between two love interests to write: the game, and which of its happenings. */
export const HappeningRequestSchema = z.object({ state: GameStateSchema, happeningId: z.string() })
export type HappeningRequest = z.input<typeof HappeningRequestSchema>

/** What was written of it, or why nothing was. */
export interface HappeningResponse {
  written?: WrittenHappening
  error?: string
}

export const NewsPictureRequestSchema = z.object({ name: z.string().max(64), prompt: z.string().max(4000) })
export type NewsPictureRequest = z.input<typeof NewsPictureRequestSchema>

export interface FeedPictureResponse {
  /** The selfie's path in the content, or null when it could not be drawn. */
  image: string | null
  error?: string
}

export interface TestConnectionResponse {
  ok: boolean
  message: string
}

/** API exposed to the renderer by the preload script as `window.api`. */
/** The language the game is in, its translation of the game's own text, and the languages there are to choose from. */
export interface LanguageView {
  language: string
  messages: Messages
  languages: Language[]
}

/** What a pack's card's cover is cut from: her neutral sprite, when there is one to read, and where her face is on it. */
export interface CardFace {
  name: string
  faceY: number
  picture?: Uint8Array
  /** The picture's type, for the window to read it by. */
  type?: string
}

/** What came of downloading a listed pack: what importing it would do, or why there is nothing to import. */
export interface CommunityDownload {
  preview?: PackPreview
  /** The zip is the one its card was made from. Not so when its maker has changed the pack since. */
  hashMatches?: boolean
  error?: string
  /** The link was a page and not the zip: it was opened in the browser. */
  notDirect?: boolean
}

export interface RendererApi {
  getContent(): Promise<ContentPack>
  getLanguage(): Promise<LanguageView>
  /** Changes the language, and with it the content: what comes back is the content as it reads in the new one. */
  setLanguage(language: string): Promise<LanguageView & { content: ContentPack }>
  /** The system's spell checker, asked a word at a time: whether it is misspelled, and what it might have been. */
  spell: { misspelled(word: string): boolean; suggestions(word: string): string[] }
  chat(request: SceneRequest): Promise<ChatResponse>
  /** Stops the scene reply being written. The call to chat then fails with CHAT_CANCELLED. */
  cancelChat(): Promise<void>
  /**
   * Hears, while a reply is still being written, that the scene is going somewhere: the character has called for the move and
   * the leaving and arriving are being written. Given what to say of it: "Going to the Library". Returns what stops the listening.
   */
  onSceneMoving(listener: (where: string) => void): () => void
  summarize(request: SceneRequest): Promise<SummarizeResponse>
  /** Asks the Main LLM to invent upcoming calendar events. May return fewer than asked, or none. */
  generateEvents(request: GenerateEventsRequest): Promise<CalendarEvent[]>
  /** Draws up a new game's course catalogue. Never rejects; without an LLM the wording is plain. */
  /** Works out what the player means by something they typed to do. Never rejects. */
  planOuting(request: PlanOutingRequest): Promise<PlanOutingResponse>
  /** Has the LLM choose his courses from what he says he wants. Rejects when it cannot be reached, or names nothing he can take. */
  pickCourses(request: PickCoursesRequest): Promise<CoursePick>
  /** Has the party say a few words as a fight below begins. Never rejects: without an LLM they say nothing. */
  banter(request: BanterRequest): Promise<BanterResponse>
  momentLines(request: MomentLinesRequest): Promise<BanterResponse>
  /**
   * Has a love interest write a message in Bloomr DMs: an answer to the player's latest (rejects
   * if the LLM can't be reached), or an unprompted invitation (never rejects).
   */
  courier(request: CourierRequest): Promise<CourierResponse>
  /** Writes the captions of today's planned Bloomr posts. Never rejects; without both the Main LLM and ComfyUI set up there are none. */
  feed(request: FeedRequest): Promise<FeedResponse>
  /** Draws the selfie for one Bloomr post on ComfyUI. Never rejects. */
  feedPicture(request: FeedPictureRequest): Promise<FeedPictureResponse>
  /** Writes the day's news story. Never rejects. */
  news(request: NewsRequest): Promise<NewsResponse>
  /** Draws the day's news picture on ComfyUI, where it is set up. Never rejects: no picture is null. */
  newsPicture(request: NewsPictureRequest): Promise<FeedPictureResponse>
  /** Writes what happened between two love interests in the LLM's words, and what each remembers of it. Never rejects. */
  happening(request: HappeningRequest): Promise<HappeningResponse>
  scenePhoto(request: SceneRequest): Promise<ScenePhotoResponse>
  /** Writes and draws the selfie he asked a love interest for. Never rejects. */
  selfie(request: SelfieRequest): Promise<SelfieResponse>
  getSettings(): Promise<SettingsView>
  saveSettings(update: SettingsUpdate): Promise<SettingsView>
  /** Sends a tiny request through the saved settings of the given profile. */
  testConnection(profileId: LlmProfileId): Promise<TestConnectionResponse>
  /** Loads the models an endpoint offers. Never rejects; a failure comes back as `error`. */
  listModels(request: ListModelsRequest): Promise<ListModelsResponse>
  listSaves(): Promise<SaveSummary[]>
  saveGame(request: SaveRequest): Promise<SaveSummary>
  loadGame(slotId: SlotId): Promise<SaveData>
  deleteSave(slotId: SlotId): Promise<void>
  /** Gives a save a name, or with an empty one takes its name away. Rejects for a slot with nothing in it. */
  renameSave(request: RenameSaveRequest): Promise<SaveSummary>
  /** The content editor. Changes are written to the user's add-on folder, never to the game's own files. */
  /** The achievements earned on this install, by id, with when; and earning more, which answers with those that were new. */
  achievements: {
    list(): Promise<Partial<Record<AchievementId, string>>>
    unlock(ids: AchievementId[]): Promise<AchievementId[]>
  }
  editor: {
    info(): Promise<EditorInfo>
    saveLoveInterest(loveInterest: unknown): Promise<EditorResult>
    /** Removes an add-on character, or puts a changed built-in one back as it shipped. */
    deleteLoveInterest(id: string): Promise<EditorResult>
    /**
     * Has the Main LLM write a new love interest from a short idea. Nothing is saved: she comes
     * back for the editor to open. Never rejects; a failure comes back as `error`.
     */
    draftLoveInterest(idea: string): Promise<{ loveInterest?: LoveInterest; error?: string }>
    /** Has the user pick a SillyTavern card (a PNG or its JSON) and reads it; nothing if they cancelled. */
    readCard(): Promise<{ card?: Card; error?: string } | null>
    /** A new character from the card last read, unsaved: as the card has her, or with the rest written by the Main LLM. */
    fromCard(request: { generate: boolean; notes?: string }): Promise<{ loveInterest?: LoveInterest; error?: string }>
    /** Adds a subject to the University, or changes one made in the editor, with a new college if it names one. */
    saveMajor(request: { major: unknown; college?: { id: string; name: string } }): Promise<EditorResult>
    /** Takes away a subject made in the editor, while nobody reads or teaches it. */
    deleteMajor(code: string): Promise<EditorResult>
    /** Has the Main LLM write a subject's courses in full. Nothing is saved. Never rejects; a failure comes back as `error`. */
    draftMajor(idea: MajorIdea): Promise<{ major?: Major; error?: string }>
    saveTrait(trait: unknown): Promise<EditorResult>
    deleteTrait(id: string): Promise<EditorResult>
    /** Adds or changes a face (`expressions`) or a sex-act (`acts`) added to the standard ones. */
    saveLook(change: { kind: LookKind; look: unknown }): Promise<EditorResult>
    /** A standard sex-act or face as changed: kept in the base pack while the game is written, and in the add-ons over it otherwise. */
    saveStandardLook(
      change: { kind: 'acts'; id: string; change: StandardActChange } | { kind: 'expressions'; id: string; change: StandardFaceChange }
    ): Promise<EditorResult>
    deleteLook(which: { kind: LookKind; id: string }): Promise<EditorResult>
    /** Adds a group or changes one, then clears out whatever of its pictures and clips the saved group no longer uses. */
    saveGroup(group: unknown): Promise<EditorResult>
    deleteGroup(id: string): Promise<EditorResult>
    /** Saves a location as changed in the editor: what is said of it, and its pictures. */
    saveLocation(location: unknown): Promise<EditorResult>
    /** Puts a changed location back as it shipped. */
    deleteLocation(id: string): Promise<EditorResult>
    /** Adds a job to the game, or changes one. Only when the game's own files are being edited. */
    saveJob(job: unknown): Promise<EditorResult>
    /** Takes a job out of the game. Only when the game's own files are being edited. */
    deleteJob(id: string): Promise<EditorResult>
    /** Adds a society to the game, or changes one. Only when the game's own files are being edited. */
    saveSociety(society: unknown): Promise<EditorResult>
    /** Takes a society out of the game. Only when the game's own files are being edited. */
    deleteSociety(id: string): Promise<EditorResult>
    /** Writes the player a new game starts with: his default name, what he starts with, and his room. */
    savePlayer(newGame: unknown): Promise<EditorResult>
    /** Puts the player back as the game shipped him. */
    resetPlayer(): Promise<EditorResult>
    /** Saves the course catalogue every new game starts with. */
    saveCatalogue(catalogue: unknown): Promise<EditorResult>
    /**
     * Has the Main LLM write titles and descriptions for a batch of courses. Nothing is saved.
     * Never rejects; a failure comes back as `error`, with the courses as they were sent.
     */
    /** Has the user pick a file, copies it into the add-on folder, and returns its content path. Null if they cancelled. */
    importAsset(request: ImportAssetRequest): Promise<string | null>
    /**
     * Asks where to save a pack of what was chosen, and writes it. Null if the player cancels. A pack with a whole
     * character in it comes back with what its card's cover is cut from, for `writeCard`.
     */
    exportPack(selection: PackSelection): Promise<{ path: string; files: number; missing: number; card?: CardFace } | null>
    /** Asks for a pack made before, for a card to be made of it. Null if the player cancels. */
    openPackForCard(): Promise<{ card?: CardFace; error?: string } | null>
    /** Writes the card of the pack last made or opened for one, with the cover cut in the window, beside the pack. */
    writeCard(cover: Uint8Array): Promise<{ path: string }>
    /** Asks for a pack and says what importing it would do. Null if the player cancels. */
    openPack(): Promise<{ preview?: PackPreview; error?: string } | null>
    /** Imports the pack last opened. */
    installPack(): Promise<EditorResult & { installed: string[]; majors: string[]; notes: string[] }>
    /** The bytes of one of the content's pictures, by its path. Rejects for a path outside the content. */
    readPicture(path: string): Promise<Uint8Array>
    /**
     * Files a WebP made from one of the content's pictures beside it (in the add-on folder, for a picture of the game's
     * own while an add-on is edited), and returns its path. The original goes once a save no longer names it.
     */
    saveOptimized(picture: OptimizedPicture): Promise<string>
    openFolder(): Promise<void>
  }
  /** The art studio's link to the user's own ComfyUI. Called only from the studio, never from a scene. */
  comfy: {
    getSettings(): Promise<ComfySettings>
    /** Rejects when the address is not one. */
    saveSettings(settings: ComfySettings): Promise<ComfySettings>
    /** Asks the address given whether ComfyUI is there. Never rejects. */
    test(baseUrl: string): Promise<ComfyTestResult>
    /** Reads the game's workflows, as the saved settings have them bound. */
    workflows(): Promise<WorkflowListResult>
    /** The game's workflows, and what each calls for. */
    bundle(): Promise<ComfyBundle>
    /** Asks the ComfyUI in the settings which of the models and nodes the game's workflows call for it lacks. Never rejects. */
    checkBundle(): Promise<ComfyBundleCheck>
    /** The models and node packs the game's workflows call for, with which models are already in place. */
    downloads(): Promise<ComfyDownloadList>
    /** Has the player pick his ComfyUI folder, finds where its models are kept, and remembers it. The list as it then is; unchanged if he cancelled. Rejects when no models folder is found there. */
    chooseModelsDir(): Promise<ComfyDownloadList>
    /** Keeps the player's Civitai key for downloads, or with an empty one forgets it. */
    setCivitaiKey(key: string): Promise<ComfyDownloadList>
    /** Downloads one of the listed models into its folder. One at a time. Never rejects. */
    downloadModel(file: string): Promise<ModelDownloadResult>
    /** Stops the download that is running, if one is. */
    cancelDownload(): Promise<void>
    /** Hears how far a download has got. Returns what stops the listening. */
    onDownloadProgress(listener: (progress: ModelDownloadProgress) => void): () => void
    /** Draws one picture and files it in the add-on folder. Never rejects; a failure comes back as `message`. */
    generate(request: GenerateArtRequest): Promise<GenerateArtResult>
    /** Makes one clip from a picture of the content and files it in the add-on folder. Never rejects; a failure comes back as `message`. */
    generateVideo(request: GenerateVideoRequest): Promise<GenerateArtResult>
    /** Gives up on the picture or clip being made, if one is. */
    cancel(): Promise<void>
  }
  /** The community listing of players' characters. Calls reject with what went wrong, in words. */
  community: {
    /** Who is signed in, if anyone. Never rejects; a listing out of reach comes back as `error`. */
    status(): Promise<{ me?: Me; error?: string }>
    /** Opens the browser at Discord and waits for the player to come through it. */
    signIn(): Promise<Me>
    cancelSignIn(): Promise<void>
    signOut(): Promise<void>
    list(query: ListingQuery): Promise<ListingPage>
    get(id: string): Promise<Listing>
    /** The signed-in player's own listings, those taken down for reports among them. */
    mine(): Promise<ListingPage>
    /**
     * Has the player pick a pack's card, in the folder packs are kept in, and reads it: the card and its cover, as a
     * picture to show. With `last`, the card just made in Edit > Packs, with no dialog. Null if they cancelled.
     */
    pickCard(last?: boolean): Promise<{ card?: ShareCard; cover?: string; error?: string } | null>
    /** Lists the card last picked. */
    publish(text: ListingText): Promise<Listing>
    /** Changes a listing of one's own; with the card last picked, when `withCard`. */
    update(request: { id: string; text: ListingText; withCard: boolean }): Promise<Listing>
    remove(request: { id: string; asAdmin: boolean }): Promise<void>
    rate(request: { id: string; stars: number }): Promise<Rated>
    report(request: { id: string; reason: string }): Promise<void>
    /** Admins only: what was reported, and why. */
    reported(): Promise<ReportedPage>
    restore(id: string): Promise<void>
    ban(userId: string): Promise<void>
    /** Downloads a listed pack, and opens it to be imported as Edit > Packs does (`editor.installPack`). Never rejects for the download. */
    download(id: string): Promise<CommunityDownload>
    cancelDownload(): Promise<void>
    onDownloadProgress(listener: (progress: { received: number; total: number }) => void): () => void
  }
}
