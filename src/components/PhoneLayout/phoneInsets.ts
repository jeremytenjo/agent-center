/**
 * The phone header and navigation bar float over the page, translucent. The
 * layout pads the page by their heights (`--phone-top-inset`,
 * `--phone-bottom-inset`) so nothing sits under them, unless the page marks
 * its main scroller with `phoneScrollUnder`: then that scroller runs under
 * both bars, padded by the same insets, so its content shows through the blur.
 * Mark at most one scroller, and only while it fills the screen.
 */
export function phoneScrollUnder(on: boolean): {
  'data-phone-scroll-under'?: ''
  className: string
} {
  return on
    ? {
        'data-phone-scroll-under': '',
        className:
          'pt-(--phone-top-inset) pb-(--phone-bottom-inset) scroll-pt-(--phone-top-inset) scroll-pb-(--phone-bottom-inset)',
      }
    : { className: '' }
}

/** Translucent bar styling, so the page scrolling underneath shows through. */
export const PHONE_FLOATING_BAR =
  'bg-background/60 backdrop-blur-lg backdrop-saturate-150'
