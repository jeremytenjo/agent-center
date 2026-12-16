import { useEffect, useState } from "react";

import {
  dominantColor,
  projectAccent,
  type ProjectWheelProject,
  type Rgb,
} from "../../core";

/**
 * Extracted logo colours, keyed by the logo itself. The overlay page stays
 * loaded between activations, so each logo is sampled once per app run.
 */
const extracted = new Map<string, Promise<Rgb | null>>();

function sampleLogo(logo: string): Promise<Rgb | null> {
  const cached = extracted.get(logo);
  if (cached) return cached;
  const sampled = new Promise<Rgb | null>((resolve) => {
    const image = new Image();
    image.onload = () => {
      const size = 32;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return resolve(null);
      context.drawImage(image, 0, 0, size, size);
      resolve(
        dominantColor({ pixels: context.getImageData(0, 0, size, size).data })
          .color,
      );
    };
    image.onerror = () => resolve(null);
    image.src = logo;
  });
  extracted.set(logo, sampled);
  return sampled;
}

/** Each project's accent: its logo's colour, normalized for the dark wheel. */
export function useProjectAccents(props: { projects: ProjectWheelProject[] }): {
  accents: Record<string, string>;
} {
  const [accents, setAccents] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      props.projects.map(async (project) => {
        const color = project.logo ? await sampleLogo(project.logo) : null;
        return [
          project.id,
          projectAccent({ extracted: color }).accent,
        ] as const;
      }),
    ).then((entries) => {
      if (!cancelled) setAccents(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
    // Sampling is cached per logo, so a new snapshot only re-reads the cache.
  }, [props.projects]);
  return { accents };
}
