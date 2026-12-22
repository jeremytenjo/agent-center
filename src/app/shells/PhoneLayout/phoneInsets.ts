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

/**
 * Classes for a page's own scroller. On a phone the page hands scrolling to
 * the shell's scroller, which runs under the floating bars, so it grows to its
 * content instead.
 */
export function phonePageScroller(phone: boolean): string {
  return phone ? 'shrink-0' : 'min-h-0 flex-1 overflow-y-auto'
}

/**
 * A list column (a heading and search above a scrolling list) that becomes the
 * page's one scroller on a phone, so the whole column runs under the bars.
 * `column` goes on the column, `list` on the list that scrolls on desktop.
 */
export function phoneListColumn(on: boolean): {
  column: { 'data-phone-scroll-under'?: ''; className: string }
  list: string
} {
  return on
    ? {
        column: {
          'data-phone-scroll-under': '',
          className:
            'overflow-y-auto overscroll-contain pt-[calc(var(--phone-top-inset)+0.75rem)] pb-[calc(var(--phone-bottom-inset)+0.75rem)] scroll-pt-(--phone-top-inset) scroll-pb-(--phone-bottom-inset)',
        },
        list: phonePageScroller(true),
      }
    : { column: { className: '' }, list: phonePageScroller(false) }
}

/** Translucent bar styling, so the page scrolling underneath shows through. */
export const PHONE_FLOATING_BAR =
  'bg-background/60 backdrop-blur-lg backdrop-saturate-150'
