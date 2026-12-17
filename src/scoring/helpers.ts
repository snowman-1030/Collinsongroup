export const clamp = (x: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, x));

/**
 * Linear ramp: 0 at `from`, 1 at `to`, clamped outside. Works in both directions:
 * ramp(wind, 50, 20) is 1 at 20 km/h or less and 0 at 50 km/h or more.
 */
export const ramp = (x: number, from: number, to: number): number => clamp((x - from) / (to - from));

/** Ideal-range thresholds: [zero below, full from, full until, zero above]. */
export type Band = readonly [a: number, b: number, c: number, d: number];

/**
 * Trapezoid: 0 at or below `a`, rising to 1 at `b`, flat until `c`, falling to 0 at `d`.
 * Used for things with an ideal range, such as temperature or wave height.
 */
export const band = (x: number, [a, b, c, d]: Band): number =>
  x < b ? ramp(x, a, b) : x > c ? ramp(x, d, c) : 1;

/** Weighted average of { value, weight } pairs. Pairs with a null value are left out. */
export function weighted(parts: { value: number | null; weight: number }[]): number | null {
  let total = 0;
  let weights = 0;
  for (const { value, weight } of parts) {
    if (value == null || Number.isNaN(value)) continue;
    total += value * weight;
    weights += weight;
  }
  return weights === 0 ? null : total / weights;
}

// WMO weather interpretation codes, as used by Open-Meteo.
export const isThunderstorm = (code: number | null): boolean => code != null && code >= 95 && code <= 99;
export const isFog = (code: number | null): boolean => code === 45 || code === 48;
export const isHeavySnow = (code: number | null): boolean => code === 75 || code === 86;
