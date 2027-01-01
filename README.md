# Breedhaven Dating Sim

An adult dating sim in which every conversation is written live by an LLM. You play one of the rare fertile men at
Breedhaven University, a modern magitech city university where women outnumber men seven to one, through a year of
classes, jobs, dates, parties and festivals. The scenes are written by the model you point it at; everything around
them is ordinary game logic: the calendar, your money and stats, courses and grades, relationships and what each woman
will and won't do, pregnancy and children, a house to build, and a dungeon under the campus.

For adults only (18+). It asks once, before anything is shown.

## What's in it

- **Twenty-one love interests**, each with her own personality, voice, schedule, wardrobe, story beats and secrets.
  Scenes with her are written by the LLM from a prompt the game builds, and what she says is checked against the
  game's rules before anything changes.
- **A year at university**: enroll in courses, sit midterms and finals, take a job, join societies, go to the
  Societies Fair, the Lantern Festival, a masquerade, a hot-spring trip.
- **Relationships and family**: arrangements from casual to exclusive or a throuple, birth control the women choose
  to stop, pregnancy, births, and a house of your own to fill with them and your children.
- **The Undercroft**: a turn-based dungeon beneath the University, fought with a party of the women you know.
- **An editor** for characters, locations, jobs, societies, groups and looks, with art drawn on your own ComfyUI.
  What you make is kept as an add-on, apart from the game's own content.
- **Voices and sound**: recorded tours, cutscenes, story beats, reactions and catch phrases, ambience for every
  place, weather and music.

## Getting started

You need [Node.js](https://nodejs.org) 22 or newer, and an LLM to write the scenes: any OpenAI-compatible endpoint
(OpenRouter, a hosted provider, or a model running on your own machine).

```sh
npm install
npm run dev
```

Then, in the app:

1. Confirm you are 18 or over.
2. Open **Settings** and fill in the **Main LLM**: its base URL, API key and model. The **NSFW LLM** is optional: it
   takes over when the main one declines a reply.
3. Start a **New Game**: choose your name and skin tone, and the year begins with orientation.

Optional, for making content rather than playing it:

- **ComfyUI** for drawing art from the editor: set the server address in Settings, or in the editor's ComfyUI tab.
  Enable **Low VRAM workflows** there to keep the same models and LoRAs while reducing render sizes. Krea 2 caps pictures at 960 pixels on the long side and about 0.52 megapixels, and runs text encoding on the CPU. MiniMax H3 renders 512 × 288 clips without RTX or AMD upscaling. Both use tiled decoding. Try a short clip first and increase the timeouts if needed. Large models may still exceed available memory. Turning the switch off restores your original workflow settings for future jobs.
- **ElevenLabs** for recording voices and sound: put `ELEVENLABS_API_KEY=...` in a `.env` file at the project root.
  Only the scripts below use it; the game plays what is already recorded.

Your saves, settings and add-ons are kept in the app's user-data folder (`%APPDATA%\breedhaven-dating-sim\` on
Windows): `saves\` holds `auto.json` and `slot1.json` to `slot40.json`, and `addons\` holds whatever you made in the
editor.

## Commands

### Running, testing, building

| Command | What it does |
|---|---|
| `npm run dev` | Run the app with hot reload. Run from source, the editor edits the game's own content (set `BREEDHAVEN_ADDONS=1` to play it as a player would, add-ons and all). |
| `npm start` | Run the last build |
| `npm run build` | Build main, preload and renderer into `out/` |
| `npm run typecheck` | Type-check everything, tests and scripts included |
| `npm test` | Run the unit tests (`npx vitest run <file>` for one file) |
| `npm run build:win` | Package for Windows, unpacked into `dist/win-unpacked/` (run the `.exe` there) |
| `npm run build:win:installer` | Package a Windows installer instead |
| `npm run build:mac` | Package a macOS `.dmg` (run on a Mac) |
| `npm run build:linux` | Package a Linux AppImage and `.tar.gz` |
| `npm run build:unpack` | Package an unpacked app, without an installer |

To sign and notarize the macOS build, copy `electron-builder.env.example` to `electron-builder.env` and fill in the
Apple credentials. Without that file the build is left unsigned.

### The Community server

`server/` is the Cloudflare Worker that lists players' characters. Its code is type-checked and tested with the game's;
its own `package.json` is only for `wrangler`. Run these in `server/` after `npm install` there.

| Command | What it does |
|---|---|
| `npm run dev` | Run the Worker locally (`wrangler dev`). Point the game at it with `BREEDHAVEN_COMMUNITY_URL=http://localhost:8787 npm run dev` in the root. |
| `npm run migrate:local` | Apply `migrations/` to the local database |
| `npm run migrate` | Apply `migrations/` to the live database |
| `npm run deploy` | Deploy the Worker |

Setting it up once: make a Discord application with the redirect `<PUBLIC_URL>/auth/callback`; run
`npx wrangler d1 create breedhaven-community` and `npx wrangler r2 bucket create breedhaven-community-covers`; fill in
`database_id`, `PUBLIC_URL`, `DISCORD_CLIENT_ID` and `ADMIN_IDS` in `wrangler.jsonc`; `npx wrangler secret put
DISCORD_CLIENT_SECRET`; then `npm run migrate` and `npm run deploy`. The game reaches it at `COMMUNITY_URL` in
`src/shared/community.ts`.

For the security update, apply `0002_security.sql` and deploy the Worker together with the updated game.
The migration invalidates all community sessions. Discord still redirects to the Worker. The browser then
returns a one-time code to an ephemeral port on `127.0.0.1` on the game computer. Only the game holds
the matching verifier. A scheduled job clears expired login records every ten minutes.

The Worker requires the Images binding and rate limit bindings in `server/wrangler.jsonc`. Per IP
(IPv6 /64), each Cloudflare location allows 180 requests per minute, including at most 15 listing
queries, five requests per authentication route and 30 writes, the writes counted before the session is
looked up. These limits do not cap total spending. D1 enforces exact per-account allowances over 24 hours:
ten new listings, ten cover processing attempts (replacements included), 30 edits, 60 ratings and five
reports, with at most 30 listings up at once. A download counts once per signed-in player and listing,
sent by the game only after the zip opened as a pack. Reports hide a listing at five only from credible
reporters: a Discord account at least 30 days old, a community account at least seven days old, and
fewer than three reports dismissed by an admin (restoring a listing dismisses its reports). Owners
cannot report their own listings. Admin removals, restores and bans go to `moderation_log`. `COVER_LIMIT` caps processing attempts across accounts at 1,000
per UTC calendar month. Text edits remain available when the budget runs out. Community ZIPs are
limited to 5 GiB, with a one-hour download timeout and a 256 MiB free-space reserve.

### Previews

Each opens the app in dev on one screen alone, for checking it without playing up to it.

| Command | What it shows |
|---|---|
| `npm run preview:loading` | The loading screen (`-- <id or first name>` for one woman; random, and a click shows another, when none is named) |
| `npm run preview:lantern` | The Lantern Festival's lantern release (`-- <id>`, or `-- <id>,<id>` for two) |
| `npm run preview:trip` | The Saltmere trip's moments, all in turn (`-- <moment>` or `-- <moment>:<id>,<id>`) |

### Content and media scripts

Run with `npx jiti scripts/<name>.ts`, or the `npm run` shortcut where there is one. Anything after `--` is passed on.

| Script | What it does |
|---|---|
| `build-catalogue.ts` | Lays out the term again (who is in which course, and when) after a character is added or changes what she studies or teaches. `--dry` to preview. |
| `prompt-size.ts` | The size of each character's opening scene prompt; `<id> --print` prints it, `--class <courseId>` a lecture's opening. |
| `make-test-save.ts` | Writes a late-game save to a slot (8 by default; `--force` to overwrite). Variants: `--midterm`, `--below`, `--booking`, `--break`, `--masquerade`, `--frost`, `--house` (two mothers and children at home) and `--epilogue` (the year over: loading it opens the epilogue). |
| `generate-icons.ts` (`npm run icons`) | Paints the emblems for jobs, places, societies, stalls, weather and Undercroft stops on ComfyUI. `-- <group or id>`, `--overwrite`, `--dry`. |
| `generate-items.ts` (`npm run items`) | Draws every item's picture on ComfyUI. `-- <ids>`, `--overwrite`, `--dry`. |
| `generate-below.ts` (`npm run below`) | Draws the Undercroft on ComfyUI: depths, enemies and relics. `--depths`, `--enemies`, `--relics`, `--overwrite`, `--dry`. |
| `generate-walks.ts` (`npm run walks`) | Draws each love interest's walking profile for the loading screen. `-- <ids>`, `--overwrite`, `--dry`. |
| `generate-clips.ts` (`npm run clips`) | Animates sex-act pictures into clips on ComfyUI, in a batch. Long-running. |
| `reencode-clips.ts` | Re-encodes the clips to AV1 in place (CRF 42), sound copied, those already AV1 passed over. `<path parts>`, `--crf <n>`, `--dry`. Run it after `npm run clips`. Needs ffmpeg with SVT-AV1. |
| `generate-births.ts` (`npm run births`) | Draws each woman's birth pictures, one per tone her child can have. `--tone` for only some. Long-running. |
| `generate-voice.ts` | Designs a love interest's voice on ElevenLabs and records her reactions and catch phrases in it: `<id> --design` for three previews, `<id> --pick <n>` to keep one, then `<id>` to record (`--overwrite` to redo). |
| `voice-lines.ts` | Records the lines written ahead (tours, orientation, the Societies Fair, first lines, the house, every story beat) in their speakers' voices. `--dry` to see what is missing, `--list <speaker>`, `--redo <keys>`. Run it after changing a line. |
| `generate-cues.ts` | The interface's sound cues on ElevenLabs as one set: takes into `out/cue-takes/` to listen to, and `--use cue=take` to put one in. |
| `generate-ambience.ts` | A place's 30-second ambience loop on ElevenLabs. `<ids>`, `--overwrite`. The prompts are in the script. |

## Project layout

```
content/default/   The game's content as JSON: characters, curriculum, locations, events, story beats, sounds
src/shared/model/  zod schemas: the shape of the content and of a save
src/shared/game/   The game's rules, as pure functions, with their tests
src/shared/i18n/   Every string the code writes, and the message format
src/main/          Electron main: loading content, saves, LLM calls, ComfyUI
src/renderer/src/  The React interface
server/            The Community listing: a Cloudflare Worker (D1, R2)
scripts/           The scripts above
docs/              How the game works, system by system
```

## How the game works

Every system, from the calendar and the LLM prompt to pregnancy, the house, the Undercroft and the sound, is described
in **[docs/SYSTEMS.md](docs/SYSTEMS.md)**: what it does, the content that tunes it and the code that runs it.

## License

Copyright (C) 2026 Potatoman760.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, version 3. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See [LICENSE](LICENSE) for the full terms.
