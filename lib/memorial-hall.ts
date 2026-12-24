export const MEMORIAL_HALL_BACKGROUNDS = [
  "/backgrounds/Golden%20hour%20meadow%20memorial%20backdrop-2.png",
  "/backgrounds/Soft%20Blue%20Dawn%20Memorial%20Sky-3.png",
  "/backgrounds/Soft%20Cherry%20Blossom%20Memorial%20Backdrop-1.png",
  "/backgrounds/Soft%20Lavender%20Botanical%20Memorial%20Background.png",
] as const;

export type MemorialHallBackground = (typeof MEMORIAL_HALL_BACKGROUNDS)[number];

export function isMemorialHallBackground(value: string | null | undefined): value is MemorialHallBackground {
  return Boolean(value && MEMORIAL_HALL_BACKGROUNDS.some((background) => background === value));
}
