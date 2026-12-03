import type { IconProps } from './icons/props.ts'

/** Native viewBox of the mess.systems "m." glyph (square, user units). */
export const MESS_MARK_VIEWBOX = { width: 32, height: 32 }

/**
 * The mess.systems "m." mark without its tile: two feedback loops drawn as one stroke
 * (ink, riding currentColor) and the single signal dot (fixed brand red, never recoloured).
 * Geometry is `logo/mark-glyph.svg` of https://github.com/mess-systems/brand.
 * The name and mark are trademarks of Pavel Evdokimov; see TRADEMARK.md in that repository.
 * @param props.size - width and height in px (default 24).
 * @param props.className - extra class for layout placement.
 * @returns the mark svg (aria-hidden; pair with the product name for accessibility).
 */
export function MessMark({ size = 24, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      className={className}
      viewBox={`0 0 ${MESS_MARK_VIEWBOX.width} ${MESS_MARK_VIEWBOX.height}`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M6.9 21V14.3A3.1 3.1 0 0 1 13.1 14.3V21M13.1 14.3A3.1 3.1 0 0 1 19.3 14.3V21"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="24.3" cy="20.2" r="2.3" fill="#E5482D" />
    </svg>
  )
}
