import type { Point } from "../projectWheelTypes";

/** Radii and spacing of the wheel, in CSS pixels. */
export type WheelDimensions = {
  innerRadius: number;
  outerRadius: number;
  /** The width of the straight gap between neighbouring wedges. */
  gap: number;
  /** Pointers closer to the center than this select nothing. */
  deadZone: number;
};

export const WHEEL_DIMENSIONS: WheelDimensions = {
  innerRadius: 96,
  outerRadius: 232,
  gap: 6,
  deadZone: 60,
};

/** Opacity of the selected wedge's project colour from its inner to its outer edge. */
export const SELECTED_GRADIENT_STOPS: { offset: number; opacity: number }[] = [
  { offset: 0, opacity: 0.05 },
  { offset: 0.5, opacity: 0.15 },
  { offset: 1, opacity: 0.35 },
];

export type Wedge = {
  index: number;
  startAngle: number;
  endAngle: number;
  midAngle: number;
  /** SVG path data, centered on the origin. */
  path: string;
  /** Where the wedge's icon and label are centered. */
  contentPoint: Point;
  /** `userSpaceOnUse` coordinates of a gradient running from the center outward. */
  gradient: { x1: number; y1: number; x2: number; y2: number };
};

const round = (value: number): number => Math.round(value * 1000) / 1000;

/** A point at `angle` degrees (0 at the top, clockwise) and `radius` from the origin. */
export function polarPoint(props: { angle: number; radius: number }): {
  point: Point;
} {
  const radians = (props.angle * Math.PI) / 180;
  return {
    point: {
      x: round(props.radius * Math.sin(radians)),
      y: round(-props.radius * Math.cos(radians)),
    },
  };
}

/** The angle, in degrees, a straight edge `gap / 2` from a radial line keeps at `radius`. */
function edgeInset(props: { gap: number; radius: number }): number {
  if (props.radius <= 0) return 0;
  return (Math.asin(Math.min(1, props.gap / 2 / props.radius)) * 180) / Math.PI;
}

function ringPath(props: { innerRadius: number; outerRadius: number }): string {
  const outer = props.outerRadius;
  const inner = props.innerRadius;
  return [
    `M 0 ${-outer} A ${outer} ${outer} 0 1 1 0 ${outer} A ${outer} ${outer} 0 1 1 0 ${-outer} Z`,
    `M 0 ${-inner} A ${inner} ${inner} 0 1 0 0 ${inner} A ${inner} ${inner} 0 1 0 0 ${-inner} Z`,
  ].join(" ");
}

function wedgePath(props: {
  startAngle: number;
  endAngle: number;
  dimensions: WheelDimensions;
}): string {
  const { innerRadius, outerRadius, gap } = props.dimensions;
  const outerInset = edgeInset({ gap, radius: outerRadius });
  const innerInset = edgeInset({ gap, radius: innerRadius });
  const outerStart = props.startAngle + outerInset;
  const outerEnd = props.endAngle - outerInset;
  const innerStart = props.startAngle + innerInset;
  const innerEnd = props.endAngle - innerInset;
  const outerLarge = outerEnd - outerStart > 180 ? 1 : 0;
  const innerLarge = innerEnd - innerStart > 180 ? 1 : 0;
  const a = polarPoint({ angle: outerStart, radius: outerRadius }).point;
  const b = polarPoint({ angle: outerEnd, radius: outerRadius }).point;
  const c = polarPoint({ angle: innerEnd, radius: innerRadius }).point;
  const d = polarPoint({ angle: innerStart, radius: innerRadius }).point;
  return [
    `M ${a.x} ${a.y}`,
    `A ${outerRadius} ${outerRadius} 0 ${outerLarge} 1 ${b.x} ${b.y}`,
    `L ${c.x} ${c.y}`,
    `A ${innerRadius} ${innerRadius} 0 ${innerLarge} 0 ${d.x} ${d.y}`,
    "Z",
  ].join(" ");
}

/**
 * Equal wedges for `count` items. The first wedge is centered at the top and the
 * rest follow clockwise, so an item's position depends only on its index.
 */
export function wheelWedges(props: {
  count: number;
  dimensions?: WheelDimensions;
}): {
  wedges: Wedge[];
} {
  const dimensions = props.dimensions ?? WHEEL_DIMENSIONS;
  if (props.count <= 0) return { wedges: [] };
  const sweep = 360 / props.count;
  const contentRadius = (dimensions.innerRadius + dimensions.outerRadius) / 2;
  return {
    wedges: Array.from({ length: props.count }, (_, index) => {
      const midAngle = index * sweep;
      const startAngle = midAngle - sweep / 2;
      const endAngle = midAngle + sweep / 2;
      const inner = polarPoint({
        angle: midAngle,
        radius: dimensions.innerRadius,
      }).point;
      const outer = polarPoint({
        angle: midAngle,
        radius: dimensions.outerRadius,
      }).point;
      return {
        index,
        startAngle,
        endAngle,
        midAngle,
        path:
          props.count === 1
            ? ringPath(dimensions)
            : wedgePath({ startAngle, endAngle, dimensions }),
        contentPoint: polarPoint({ angle: midAngle, radius: contentRadius })
          .point,
        gradient: { x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y },
      };
    }),
  };
}

/** Keeps a wheel of `radius` (plus `margin`) inside a `width` × `height` area. */
export function clampWheelCenter(props: {
  point: Point;
  width: number;
  height: number;
  radius: number;
}): { center: Point } {
  const clamp = (value: number, size: number): number =>
    size < props.radius * 2
      ? size / 2
      : Math.min(Math.max(value, props.radius), size - props.radius);
  return {
    center: {
      x: clamp(props.point.x, props.width),
      y: clamp(props.point.y, props.height),
    },
  };
}
