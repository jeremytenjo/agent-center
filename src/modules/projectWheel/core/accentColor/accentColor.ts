export type Rgb = { r: number; g: number; b: number };
type Hsl = { h: number; s: number; l: number };

/** The colour of a project without a logo colour: the fallback icon's muted tone. */
export const FALLBACK_ACCENT = "var(--muted-foreground)";

export function rgbToHsl(props: { color: Rgb }): { hsl: Hsl } {
  const r = props.color.r / 255;
  const g = props.color.g / 255;
  const b = props.color.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { hsl: { h: 0, s: 0, l } };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r
      ? ((g - b) / d + (g < b ? 6 : 0)) * 60
      : max === g
        ? ((b - r) / d + 2) * 60
        : ((r - g) / d + 4) * 60;
  return { hsl: { h, s, l } };
}

export function hslToRgb(props: { hsl: Hsl }): { color: Rgb } {
  const { h, s, l } = props.hsl;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  const channel = (value: number): number => Math.round((value + m) * 255);
  return { color: { r: channel(r), g: channel(g), b: channel(b) } };
}

/**
 * The logo's most prominent colourful hue, from RGBA pixels. Transparent,
 * near-black, near-white and grey pixels do not count; a logo with too little
 * colour has none.
 */
export function dominantColor(props: { pixels: ArrayLike<number> }): {
  color: Rgb | null;
} {
  const buckets = Array.from({ length: 12 }, () => ({
    weight: 0,
    r: 0,
    g: 0,
    b: 0,
  }));
  let opaque = 0;
  Array.from({ length: Math.floor(props.pixels.length / 4) }).forEach(
    (_, index) => {
      const offset = index * 4;
      const alpha = props.pixels[offset + 3] ?? 0;
      if (alpha < 128) return;
      opaque += 1;
      const color = {
        r: props.pixels[offset] ?? 0,
        g: props.pixels[offset + 1] ?? 0,
        b: props.pixels[offset + 2] ?? 0,
      };
      const { hsl } = rgbToHsl({ color });
      if (hsl.s < 0.25 || hsl.l < 0.12 || hsl.l > 0.92) return;
      const bucket = buckets[Math.floor(hsl.h / 30) % 12]!;
      const weight = hsl.s * (alpha / 255);
      bucket.weight += weight;
      bucket.r += color.r * weight;
      bucket.g += color.g * weight;
      bucket.b += color.b * weight;
    },
  );
  const best = buckets.reduce((top, bucket) =>
    bucket.weight > top.weight ? bucket : top,
  );
  if (opaque === 0 || best.weight < opaque * 0.04) return { color: null };
  return {
    color: {
      r: Math.round(best.r / best.weight),
      g: Math.round(best.g / best.weight),
      b: Math.round(best.b / best.weight),
    },
  };
}

/** Keeps a logo colour vivid and light enough to read against the dark wheel. */
export function normalizeAccent(props: { color: Rgb }): { color: Rgb } {
  const { hsl } = rgbToHsl({ color: props.color });
  return {
    color: hslToRgb({
      hsl: {
        h: hsl.h,
        s: Math.min(Math.max(hsl.s, 0.45), 0.9),
        l: Math.min(Math.max(hsl.l, 0.55), 0.7),
      },
    }).color,
  };
}

/** The CSS colour of a project: its logo's colour, or the fallback tone. */
export function projectAccent(props: { extracted: Rgb | null | undefined }): {
  accent: string;
} {
  if (!props.extracted) return { accent: FALLBACK_ACCENT };
  const { color } = normalizeAccent({ color: props.extracted });
  return { accent: `rgb(${color.r} ${color.g} ${color.b})` };
}
