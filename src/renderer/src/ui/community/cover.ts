import { COVER_HEIGHT, COVER_WIDTH, MAX_COVER_BYTES, coverCrop, type Listing } from '../../../../shared/community'
import type { CardFace } from '../../../../shared/types'
import { t } from '../../../../shared/i18n'

/** A listing's cover, as the main process serves it: fetched from the listing once, and kept. */
export const coverUrl = (listing: Pick<Listing, 'cover'>): string => `content://community/${encodeURIComponent(listing.cover)}`

// Lower each time a cover comes out too big; a face in a frame this size is well under the limit at the first.
const QUALITIES = [0.86, 0.75, 0.6]
// The wood a portrait without a picture stands on, and the ink of her initial.
const WOOD = '#25301f'
const INK = '#d9dec8'

/**
 * Cuts a card's cover from her sprite as her portraits are cut, and writes it as a JPEG. The window does the cutting:
 * a canvas reads every kind of picture a pack can hold. Without a picture, her initial on wood.
 */
export async function cutCover(face: CardFace): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(COVER_WIDTH, COVER_HEIGHT)
  const ink = canvas.getContext('2d')!
  ink.fillStyle = WOOD
  ink.fillRect(0, 0, COVER_WIDTH, COVER_HEIGHT)
  const bitmap = face.picture && (await createImageBitmap(new Blob([new Uint8Array(face.picture)], { type: face.type })).catch(() => undefined))
  if (bitmap) {
    const crop = coverCrop(bitmap.width, bitmap.height, face.faceY)
    ink.imageSmoothingQuality = 'high'
    ink.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, COVER_WIDTH, COVER_HEIGHT)
    bitmap.close()
  } else {
    ink.fillStyle = INK
    ink.font = `${Math.round(COVER_HEIGHT * 0.45)}px serif`
    ink.textAlign = 'center'
    ink.textBaseline = 'middle'
    ink.fillText(face.name.slice(0, 1).toUpperCase(), COVER_WIDTH / 2, COVER_HEIGHT / 2)
  }
  for (const quality of QUALITIES) {
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
    if (blob.type === 'image/jpeg' && blob.size <= MAX_COVER_BYTES) return new Uint8Array(await blob.arrayBuffer())
  }
  throw new Error(t('editor.packs.badCover'))
}
