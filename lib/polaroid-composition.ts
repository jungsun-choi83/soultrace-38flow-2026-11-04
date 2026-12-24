export const POLAROID_ASPECT_RATIOS = ["3:4", "1:1", "4:5"] as const;
export type PolaroidAspectRatio = (typeof POLAROID_ASPECT_RATIOS)[number];
export type CompositionMode = "automatic" | "manual";

export type PolaroidComposition = {
  mode: CompositionMode;
  aspectRatio: PolaroidAspectRatio;
  /** Horizontal pet center, normalized to [0, 1]. */
  x: number;
  /** Paw baseline, normalized to [0, 1]. */
  y: number;
  /** Multiplier of the theme preset's maximum pet bounds. */
  scale: number;
};

export const POLAROID_OUTPUT_SIZES: Record<PolaroidAspectRatio, { width: number; height: number }> = {
  "3:4": { width: 1152, height: 1536 },
  "1:1": { width: 1024, height: 1024 },
  "4:5": { width: 1024, height: 1280 },
};

export function isPolaroidAspectRatio(value: string): value is PolaroidAspectRatio {
  return (POLAROID_ASPECT_RATIOS as readonly string[]).includes(value);
}

export function parsePolaroidComposition(form: FormData): PolaroidComposition | null {
  const mode = String(form.get("compositionMode") ?? "automatic");
  const aspectRatio = String(form.get("aspectRatio") ?? "3:4");
  const rawX = Number(form.get("compositionX") ?? 0.5);
  const rawY = Number(form.get("compositionY") ?? 0.72);
  const rawScale = Number(form.get("compositionScale") ?? 1);
  if ((mode !== "automatic" && mode !== "manual") || !isPolaroidAspectRatio(aspectRatio)) return null;
  if (mode === "automatic") return { mode, aspectRatio, x: 0.5, y: 0.72, scale: 1 };
  if (!Number.isFinite(rawScale) || rawScale < 0.8 || rawScale > 1.4) return null;
  if (!Number.isFinite(rawX) || rawX < 0.18 * rawScale || rawX > 1 - 0.18 * rawScale) return null;
  if (!Number.isFinite(rawY) || rawY < 0.52 * rawScale || rawY > 0.94) return null;
  return { mode, aspectRatio, x: rawX, y: rawY, scale: rawScale };
}

export function cropToAspect(width: number, height: number, aspectRatio: PolaroidAspectRatio) {
  const target = POLAROID_OUTPUT_SIZES[aspectRatio];
  const ratio = target.width / target.height;
  const sourceRatio = width / height;
  if (sourceRatio > ratio) {
    const cropWidth = Math.round(height * ratio);
    return { left: Math.floor((width - cropWidth) / 2), top: 0, width: cropWidth, height };
  }
  const cropHeight = Math.round(width / ratio);
  return { left: 0, top: Math.floor((height - cropHeight) / 2), width, height: cropHeight };
}
