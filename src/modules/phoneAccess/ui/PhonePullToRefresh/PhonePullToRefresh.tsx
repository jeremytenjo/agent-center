import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { ArrowDownIcon, Loader2Icon } from "lucide-react";

import { cn } from "../../../../lib/utils";

/** How far the finger travels, after resistance, before letting go refreshes. */
const TRIGGER_DISTANCE = 64;
const MAX_DISTANCE = 112;
/** Where the content rests while the refresh runs. */
const HOLD_DISTANCE = 52;
/** Keep the spinner up long enough to read as a refresh even when the data is cached. */
const MIN_REFRESH_MS = 450;

const isAtTop = (scroller: HTMLElement | null | undefined): boolean =>
  (scroller
    ? scroller.scrollTop
    : (document.scrollingElement?.scrollTop ?? window.scrollY)) <= 0;

/**
 * Pull down at the top of a list to refresh it, as in native iOS lists. Works
 * on the page scroll (omit `scrollRef`) or on a scrolling element (pass it).
 * Horizontal drags are left alone, so swipe-to-archive rows keep working.
 */
export function PhonePullToRefresh(props: {
  onRefresh: () => Promise<unknown>;
  scrollRef?: RefObject<HTMLElement | null>;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [distance, setDistance] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef({
    onRefresh: props.onRefresh,
    refreshing,
    disabled: props.disabled,
  });
  latest.current = {
    onRefresh: props.onRefresh,
    refreshing,
    disabled: props.disabled,
  };

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let start: { x: number; y: number } | null = null;
    let axis: "pull" | "ignore" | null = null;
    let pulled = 0;

    const reset = (): void => {
      start = null;
      axis = null;
      setDragging(false);
    };

    const onStart = (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (
        !touch ||
        event.touches.length > 1 ||
        latest.current.refreshing ||
        latest.current.disabled ||
        !isAtTop(props.scrollRef?.current)
      )
        return;
      start = { x: touch.clientX, y: touch.clientY };
      axis = null;
      pulled = 0;
    };

    const onMove = (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (!start || !touch || axis === "ignore") return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (axis === null) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        // Decide once: sideways or upward drags belong to the rows and the scroller.
        axis = dy > 0 && Math.abs(dy) > Math.abs(dx) ? "pull" : "ignore";
        if (axis === "ignore") return;
        setDragging(true);
      }
      if (dy <= 0) {
        pulled = 0;
        setDistance(0);
        return;
      }
      // Stop the page from scrolling or bouncing while the list follows the finger.
      if (event.cancelable) event.preventDefault();
      pulled = Math.min(MAX_DISTANCE, dy * 0.5);
      setDistance(pulled);
    };

    const onEnd = (): void => {
      if (!start) return;
      const shouldRefresh = axis === "pull" && pulled >= TRIGGER_DISTANCE;
      reset();
      if (!shouldRefresh) {
        setDistance(0);
        return;
      }
      setRefreshing(true);
      setDistance(HOLD_DISTANCE);
      const startedAt = Date.now();
      void latest.current
        .onRefresh()
        .catch(() => undefined)
        .then(
          () =>
            new Promise((resolve) =>
              setTimeout(
                resolve,
                Math.max(0, MIN_REFRESH_MS - (Date.now() - startedAt)),
              ),
            ),
        )
        .then(() => {
          setRefreshing(false);
          setDistance(0);
        });
    };

    root.addEventListener("touchstart", onStart, { passive: true });
    root.addEventListener("touchmove", onMove, { passive: false });
    root.addEventListener("touchend", onEnd);
    root.addEventListener("touchcancel", onEnd);
    return () => {
      root.removeEventListener("touchstart", onStart);
      root.removeEventListener("touchmove", onMove);
      root.removeEventListener("touchend", onEnd);
      root.removeEventListener("touchcancel", onEnd);
    };
  }, [props.scrollRef]);

  const progress = Math.min(1, distance / TRIGGER_DISTANCE);
  const armed = distance >= TRIGGER_DISTANCE;

  return (
    <div ref={rootRef} className={cn("relative", props.className)}>
      <div
        aria-hidden={!refreshing}
        className="pointer-events-none absolute inset-x-0 top-0 flex justify-center"
        style={{ height: distance, opacity: refreshing ? 1 : progress }}
      >
        <span
          role={refreshing ? "status" : undefined}
          aria-label={refreshing ? "Refreshing" : undefined}
          className="mt-auto mb-2.5 flex size-8 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-sm"
        >
          {refreshing ? (
            <Loader2Icon className="size-4 motion-safe:animate-spin" />
          ) : (
            <ArrowDownIcon
              className={cn(
                "size-4 motion-safe:transition-transform motion-safe:duration-200",
                armed && "rotate-180 text-foreground",
              )}
            />
          )}
        </span>
      </div>
      <div
        className={cn(
          !dragging &&
            "motion-safe:transition-transform motion-safe:duration-300",
        )}
        style={
          distance
            ? { transform: `translate3d(0, ${distance}px, 0)` }
            : undefined
        }
      >
        {props.children}
      </div>
    </div>
  );
}
