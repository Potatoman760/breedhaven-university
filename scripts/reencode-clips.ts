/**
 * Re-encodes the game's clips (every .mp4 under content/default) from H.264 to AV1, in place and under the same names,
 * to shrink the shipped game: AV1 at CRF 42 is about two fifths of the size the clips come out of ComfyUI at, and
 * hard to tell from them in playback. Electron's Chromium plays AV1 in an .mp4 on every platform, so nothing that
 * names a clip changes. The sound is copied as it is. Needs ffmpeg and ffprobe (with SVT-AV1) on the PATH.
 *
 *   npx jiti scripts/reencode-clips.ts                  every clip not yet AV1
 *   npx jiti scripts/reencode-clips.ts maren saltmere   only clips whose path holds one of these
 *   npx jiti scripts/reencode-clips.ts --crf 38         another quality (lower is better and larger)
 *   npx jiti scripts/reencode-clips.ts --dry            say what it would re-encode, and do nothing
 *
 * The original is replaced, so it survives only in git or a backup. A clip already AV1 is passed over, so it can be
 * stopped and run again, and run after `npm run clips` to bring the new ones down.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'

const PACK = resolve('content', 'default')

function readArgs(argv: string[]): { dry: boolean; crf: number; only: string[] } {
  const only: string[] = []
  let dry = false
  let crf = 42
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry') dry = true
    else if (arg === '--crf') crf = Number(argv[++i])
    else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`)
    else only.push(arg)
  }
  if (!Number.isInteger(crf) || crf < 0 || crf > 63) throw new Error('--crf takes a whole number from 0 to 63')
  return { dry, crf, only }
}

function clipsUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return clipsUnder(path)
    return entry.name.toLowerCase().endsWith('.mp4') ? [path] : []
  })
}

function probe(path: string): { codec: string; duration: number } {
  const run = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name:format=duration', '-of', 'json', path], { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`ffprobe failed on ${path}: ${run.stderr.trim()}`)
  const out = JSON.parse(run.stdout) as { streams?: { codec_name?: string }[]; format?: { duration?: string } }
  return { codec: out.streams?.[0]?.codec_name ?? '', duration: Number(out.format?.duration ?? 0) }
}

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`

function main(): void {
  const { dry, crf, only } = readArgs(process.argv.slice(2))
  const all = clipsUnder(PACK).sort()
  const chosen = only.length ? all.filter((path) => only.some((part) => relative(PACK, path).split(sep).join('/').includes(part))) : all
  const todo = chosen.filter((path) => probe(path).codec !== 'av1')
  console.log(`${todo.length} of ${chosen.length} clips to re-encode at CRF ${crf}${chosen.length > todo.length ? ` (${chosen.length - todo.length} already AV1)` : ''}`)
  if (dry) {
    for (const path of todo) console.log(`  ${relative(PACK, path)}  ${mb(statSync(path).size)}`)
    return
  }

  // Written outside the pack, so the app or a build reading it meanwhile never meets a half-written clip.
  const scratch = mkdtempSync(join(tmpdir(), 'breedhaven-av1-'))
  let before = 0
  let after = 0
  let failed = 0
  const started = Date.now()
  try {
    todo.forEach((path, index) => {
      const name = relative(PACK, path)
      const out = join(scratch, `clip-${index}.mp4`)
      const source = probe(path)
      const run = spawnSync(
        'ffmpeg',
        ['-v', 'error', '-y', '-i', path, '-map', '0', '-c:v', 'libsvtav1', '-preset', '5', '-crf', String(crf), '-g', '48', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', out],
        { encoding: 'utf8' }
      )
      const made = run.status === 0 && existsSync(out) ? probe(out) : undefined
      // A clip that came out short or empty would loop wrongly in a scene: keep the old one.
      if (!made || made.codec !== 'av1' || Math.abs(made.duration - source.duration) > 0.25) {
        failed++
        console.log(`FAILED ${name}: ${run.stderr.trim().split('\n').pop() ?? 'no output'}`)
        return
      }
      const old = statSync(path).size
      const now = statSync(out).size
      if (now >= old) {
        console.log(`${index + 1}/${todo.length} ${name}: kept, AV1 was no smaller`)
        return
      }
      // A rename fails across drives (the temp folder on C:, the repo elsewhere), so copy over the original then.
      try {
        renameSync(out, path)
      } catch {
        copyFileSync(out, path)
      }
      before += old
      after += now
      console.log(`${index + 1}/${todo.length} ${name}: ${mb(old)} -> ${mb(now)}`)
    })
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  const minutes = Math.round((Date.now() - started) / 60000)
  console.log(`Re-encoded ${mb(before)} -> ${mb(after)} (saved ${mb(before - after)}) in ${minutes} min${failed ? `; ${failed} failed and were left as they were` : ''}`)
}

main()
