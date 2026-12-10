import { useState } from 'react'
import { t } from '../../../shared/i18n'
import { Button } from './Button'
import { StarIcon } from './icons'

const FIVE = [1, 2, 3, 4, 5]

/** A rating out of five, as stars: filled up to the nearest half-star's worth, rounded to whole ones. */
export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  const whole = Math.round(value)
  return (
    <span className="stars" role="img" aria-label={t('community.stars.of', { n: value.toFixed(1) })}>
      {FIVE.map((n) => (
        <StarIcon key={n} size={size} filled={n <= whole} />
      ))}
    </span>
  )
}

/** Five stars to give a rating with: the one pressed and those before it. Lit as far as the pointer is, while it is over them. */
export function StarPicker({ value, disabled, onPick }: { value?: number; disabled?: boolean; onPick: (stars: number) => void }) {
  const [hover, setHover] = useState<number>()
  const lit = hover ?? value ?? 0
  return (
    <span className="stars picker" onMouseLeave={() => setHover(undefined)}>
      {FIVE.map((n) => (
        <Button
          key={n}
          variant="quiet"
          size="small"
          className="star"
          disabled={disabled}
          aria-pressed={value === n}
          aria-label={t('community.stars.give', { n })}
          onMouseEnter={() => setHover(n)}
          onClick={() => onPick(n)}
        >
          <StarIcon size={20} filled={n <= lit} />
        </Button>
      ))}
    </span>
  )
}
