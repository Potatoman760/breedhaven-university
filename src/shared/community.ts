import { z } from "zod";

/**
 * The community listing: players' characters, found and rated in the game. The server keeps what a pack is (a share
 * card: names, a cover, counts and the zip's hash) and where its maker put it; never the pack itself. This file is
 * read by the server as well as the game, so it leans on nothing but zod.
 */

/** Where the listing is. A run from source can point elsewhere with `BREEDHAVEN_COMMUNITY_URL`. */
export const COMMUNITY_URL = "https://community.breedhaven.com";

export const MAX_DOWNLOAD_BYTES = 5 * 1024 ** 3;
export const CARD_FORMAT = 1;
/** What a card's zip holds: the card itself, and the cover the listing shows. */
export const CARD_JSON = "card.json";
export const CARD_COVER = "cover.jpg";
/** A card sits beside its pack: `summer.zip` and `summer.card.zip`. */
export const CARD_SUFFIX = ".card.zip";

/** The cover, six wide to seven tall as every portrait in the game is. */
export const COVER_WIDTH = 384;
export const COVER_HEIGHT = 448;
export const MAX_COVER_BYTES = 300 * 1024;
export const MAX_CARD_BYTES = 1024 * 1024;
export const BIO_LENGTH = 600;

const safeId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const count = z.number().int().min(0);

export const CardCharacterSchema = z.object({
  id: safeId,
  name: z.string().trim().min(1).max(80),
  age: z.number().int().min(18).max(10_000),
  role: z.string().max(200).default(""),
  kind: z.enum(["student", "teacher", "outsider", "npc"]).optional(),
  male: z.object({ sire: z.boolean() }).optional(),
  /** What she studies, or the department she teaches in. */
  subject: z.string().max(120).optional(),
  bio: z.string().max(BIO_LENGTH).default(""),
  traits: z.array(z.string().max(60)).max(30).default([]),
}).refine((who) => !who.male || who.kind === "npc");
export type CardCharacter = z.infer<typeof CardCharacterSchema>;

/** What a pack is, told without opening it. Made from the pack's own manifest, so it can't claim what the pack lacks. */
export const ShareCardSchema = z.object({
  format: z.literal(CARD_FORMAT),
  packName: z.string().trim().min(1).max(64),
  packBytes: z.number().int().positive().max(MAX_DOWNLOAD_BYTES),
  packSha256: z.string().regex(/^[0-9a-f]{64}$/),
  gameVersion: z.string().max(32),
  pictures: count,
  clips: count,
  sounds: count,
  characters: z.array(CardCharacterSchema).min(1).max(50),
});
export type ShareCard = z.infer<typeof ShareCardSchema>;

export const LISTING_SORTS = ["new", "top", "downloads"] as const;
export type ListingSort = (typeof LISTING_SORTS)[number];

export const TagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9 -]{0,23}$/);
export const MAX_TAGS = 8;

/** Where a pack can be had: a page on the web, and nothing that would reach into the player's own network. */
export const PackLinkSchema = z
  .string()
  .trim()
  .max(500)
  .url()
  .refine((link) => link.startsWith("https://"));

/** What a maker says of a listing, beyond the card. */
export const ListingTextSchema = z.object({
  url: PackLinkSchema,
  description: z.string().trim().max(2000).default(""),
  tags: z.array(TagSchema).max(MAX_TAGS).default([]),
  /** The language its characters are written in. */
  language: z.string().trim().min(2).max(16).default("en"),
});
export type ListingText = z.infer<typeof ListingTextSchema>;

export const ListingSchema = z.object({
  id: z.string(),
  owner: z.object({ id: z.string(), name: z.string() }),
  card: ShareCardSchema,
  url: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  language: z.string(),
  /** The cover's key, served at `/v1/covers/<key>`. */
  cover: z.string(),
  rating: z.object({ average: z.number(), count: count }),
  downloads: count,
  reports: count,
  /** Taken out of the listing until an admin has looked: reported too often. */
  hidden: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** The stars the one asking gave it, when signed in and they did. */
  myStars: z.number().int().min(1).max(5).optional(),
});
export type Listing = z.infer<typeof ListingSchema>;

export const ListingPageSchema = z.object({
  listings: z.array(ListingSchema),
  next: z.string().optional(),
});
export type ListingPage = z.infer<typeof ListingPageSchema>;

export const ListingQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  tag: TagSchema.optional(),
  sort: z.enum(LISTING_SORTS).default("new"),
  cursor: z.string().max(200).optional(),
});
export type ListingQuery = z.input<typeof ListingQuerySchema>;

/** What an admin sees of the listings that were reported: each with why. */
export const ReportedPageSchema = z.object({
  listings: z.array(ListingSchema),
  reasons: z.record(z.string(), z.array(z.string())),
});
export type ReportedPage = z.infer<typeof ReportedPageSchema>;

/** A rating given, and the listing's as it then is. */
export const RatedSchema = z.object({
  rating: z.object({ average: z.number(), count: count }),
  myStars: z.number().int().min(1).max(5),
});
export type Rated = z.infer<typeof RatedSchema>;

export const StarsSchema = z.object({ stars: z.number().int().min(1).max(5) });
export const ReportSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export const MeSchema = z.object({
  id: z.string(),
  name: z.string(),
  admin: z.boolean(),
});
export type Me = z.infer<typeof MeSchema>;

/** What can go wrong, by name: the game says it in the player's language. */
export const COMMUNITY_ERRORS = [
  "notSignedIn",
  "banned",
  "notFound",
  "notYours",
  "badCard",
  "badCover",
  "badRequest",
  "tooMany",
  "ownListing",
  "alreadyReported",
  "server",
] as const;
export type CommunityError = (typeof COMMUNITY_ERRORS)[number];
export const ErrorReplySchema = z.object({ error: z.enum(COMMUNITY_ERRORS) });

export const SignInExchangeSchema = z.object({
  verifier: z.string().min(32).max(128),
  code: z.string().regex(/^[\w-]{43}$/),
});
export const SignInReplySchema = z.object({ token: z.string().min(1) });

/**
 * Where a cover is cut from a full-body sprite: as the game's portraits are, the sprite at 260% of the frame's width,
 * its point `faceY`% down lying `faceY`% down the frame. In the sprite's own pixels.
 */
export function coverCrop(
  width: number,
  height: number,
  faceY: number,
): { x: number; y: number; width: number; height: number } {
  const cropWidth = width / 2.6;
  const cropHeight = Math.min(height, (cropWidth * COVER_HEIGHT) / COVER_WIDTH);
  return {
    x: (width - cropWidth) / 2,
    y: ((height - cropHeight) * Math.min(100, Math.max(0, faceY))) / 100,
    width: cropWidth,
    height: cropHeight,
  };
}

/**
 * A listing's place among the best: its average pulled toward the middle by a few imagined middling votes, so that a
 * single five-star rating does not put it above one loved by many.
 */
export function rankScore(sum: number, count: number): number {
  const PRIOR_VOTES = 5;
  const PRIOR_AVERAGE = 3;
  return (sum + PRIOR_VOTES * PRIOR_AVERAGE) / (count + PRIOR_VOTES);
}
