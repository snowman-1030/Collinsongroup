import { band, isFog, isHeavySnow, isThunderstorm, ramp, weighted, type Band } from './helpers.js';
import type { ActivityScore, DailyWeather } from '../types.js';

/**
 * Every scorer takes one day of stored weather and returns:
 *   { score: 0–100, available: boolean, reasons: string[] }
 *
 * The same pattern throughout:
 *   - Hard constraints are gates. No snow means no skiing, and a non-coastal
 *     place means no surfing (available: false, score 0). Gusts strong enough
 *     to close lifts multiply the score towards 0.
 *   - Soft preferences are a weighted average of 0–1 sub-scores, so each
 *     threshold below is easy to read and to argue about.
 * The thresholds are judgement calls, not research. They're named in one place
 * so a product or domain expert can tune them without reading the logic.
 */

// ---------------------------------------------------------------- Skiing
const SKI = {
  minDepthM: 0.05, //            below this and no fresh snow: nothing to ski
  goodDepthM: 0.6, //            a solid base
  powderCm: 15, //               fresh snow that makes a great day
  tempBand: [-25, -12, -1, 6] as Band, // too cold, ideal, slushy above about +6 °C max
  liftCloseGustKmh: 90, //       lifts typically close
  liftOkGustKmh: 50,
} as const;

export function scoreSkiing(d: DailyWeather): ActivityScore {
  const depth = d.snowDepthM ?? 0;
  const fresh = d.snowfallCm ?? 0;
  if (depth < SKI.minDepthM && fresh < 2) {
    return { score: 0, available: false, reasons: ['No skiable snow cover forecast'] };
  }

  const reasons: string[] = [];
  const cover = ramp(depth, SKI.minDepthM, SKI.goodDepthM);
  const powder = ramp(fresh, 0, SKI.powderCm);
  const temp = d.tempMaxC == null ? null : band(d.tempMaxC, SKI.tempBand);
  const visibility = isFog(d.weatherCode) || isHeavySnow(d.weatherCode) ? 0.4 : 1;
  const liftsOpen = d.windGustsMaxKmh == null ? 1 : ramp(d.windGustsMaxKmh, SKI.liftCloseGustKmh, SKI.liftOkGustKmh);

  reasons.push(`Snow depth ~${Math.round(depth * 100)} cm`);
  if (fresh >= 5) reasons.push(`${Math.round(fresh)} cm fresh snow`);
  if (d.tempMaxC != null && d.tempMaxC > 3) reasons.push('Warm: soft or slushy snow likely');
  if (visibility < 1) reasons.push('Poor visibility');
  if (liftsOpen < 0.5) reasons.push('Strong gusts may close lifts');

  const quality = weighted([
    { value: cover, weight: 0.45 },
    { value: powder, weight: 0.2 },
    { value: temp, weight: 0.2 },
    { value: visibility, weight: 0.15 },
  ]);
  return { score: toScore((quality ?? 0) * liftsOpen), available: true, reasons };
}

// ---------------------------------------------------------------- Surfing
const SURF = {
  flatM: 0.2, //                    effectively flat: unsurfable
  waveBand: [0.3, 0.9, 2.5, 4.5] as Band, // metres: too flat, fun to solid, too big for most surfers
  periodFrom: 6, //                 short-period wind swell: weak and messy
  periodTo: 12, //                  long-period groundswell: clean and powerful
  calmWindKmh: 12,
  blownOutWindKmh: 40,
} as const;

export function scoreSurfing(d: DailyWeather): ActivityScore {
  if (d.waveHeightMaxM == null) {
    return { score: 0, available: false, reasons: ['No marine forecast: not a coastal location'] };
  }

  const reasons: string[] = [];
  const size = band(d.waveHeightMaxM, SURF.waveBand);
  const periodS = d.swellWavePeriodMaxS ?? d.wavePeriodMaxS;
  const period = periodS == null ? null : ramp(periodS, SURF.periodFrom, SURF.periodTo);
  // Wind direction relative to the beach (offshore vs onshore) matters as much as
  // strength, but that needs each spot's orientation, which we don't have. Strength only.
  const wind = d.windSpeedMaxKmh == null ? null : ramp(d.windSpeedMaxKmh, SURF.blownOutWindKmh, SURF.calmWindKmh);
  const lightning = isThunderstorm(d.weatherCode) ? 0.3 : 1;
  // Gate: with no rideable waves, calm wind and a long period count for nothing.
  const rideable = ramp(d.waveHeightMaxM, SURF.flatM, SURF.waveBand[0] + 0.2);

  reasons.push(`Waves up to ${d.waveHeightMaxM.toFixed(1)} m`);
  if (periodS != null) reasons.push(`Swell period ${Math.round(periodS)} s`);
  if (d.waveHeightMaxM < SURF.waveBand[1]) reasons.push('Small surf');
  if (d.waveHeightMaxM > SURF.waveBand[2]) reasons.push('Large surf: experienced surfers only');
  if (wind != null && wind < 0.4) reasons.push('Windy: choppy conditions');
  if (lightning < 1) reasons.push('Thunderstorms forecast');

  const quality = weighted([
    { value: size, weight: 0.5 },
    { value: period, weight: 0.3 },
    { value: wind, weight: 0.2 },
  ]);
  return { score: toScore((quality ?? 0) * lightning * rideable), available: true, reasons };
}

// ---------------------------------------------------------------- Outdoor sightseeing
const OUTDOOR = {
  tempBand: [0, 16, 26, 36] as Band, // daily max °C
  dryMm: 0.2,
  wetMm: 10,
  calmWindKmh: 20,
  windyKmh: 55,
} as const;

export function scoreOutdoorSightseeing(d: DailyWeather): ActivityScore {
  const reasons: string[] = [];
  const comfort = d.tempMaxC == null ? null : band(d.tempMaxC, OUTDOOR.tempBand);
  const dry = d.precipitationMm == null ? null : ramp(d.precipitationMm, OUTDOOR.wetMm, OUTDOOR.dryMm);
  const sun = d.sunshineS != null && d.daylightS ? Math.min(1, d.sunshineS / d.daylightS) : null;
  const wind = d.windSpeedMaxKmh == null ? null : ramp(d.windSpeedMaxKmh, OUTDOOR.windyKmh, OUTDOOR.calmWindKmh);
  const storm = isThunderstorm(d.weatherCode) ? 0.4 : 1;

  if (d.tempMaxC != null) {
    if (d.tempMaxC < 5) reasons.push(`Cold (max ${Math.round(d.tempMaxC)} °C)`);
    else if (d.tempMaxC > 30) reasons.push(`Hot (max ${Math.round(d.tempMaxC)} °C)`);
    else reasons.push(`Max ${Math.round(d.tempMaxC)} °C`);
  }
  if (d.precipitationMm != null && d.precipitationMm >= 1) reasons.push(`${d.precipitationMm.toFixed(1)} mm precipitation`);
  else if (d.precipitationMm != null) reasons.push('Dry');
  if (sun != null && sun >= 0.6) reasons.push('Mostly sunny');
  if (wind != null && wind < 0.4) reasons.push('Windy');
  if (storm < 1) reasons.push('Thunderstorms forecast');

  const quality = weighted([
    { value: dry, weight: 0.4 },
    { value: comfort, weight: 0.3 },
    { value: sun, weight: 0.2 },
    { value: wind, weight: 0.1 },
  ]);
  return { score: toScore((quality ?? 0) * storm), available: true, reasons };
}

// ---------------------------------------------------------------- Indoor sightseeing
/**
 * Museums and galleries work in any weather, so taken literally indoor
 * sightseeing is "good" every day. That makes it useless in a ranking: it
 * would come first nearly everywhere. Instead we score it relative to being
 * outdoors: it's the better choice when outdoor weather is poor and the weaker
 * one when outdoor weather is great, with a floor of 20 because it's never
 * actually bad. Severe weather that makes travel harder (storms, heavy snow,
 * gales) takes it down a little. This is a product assumption (see README).
 */
export function scoreIndoorSightseeing(d: DailyWeather, outdoor: ActivityScore = scoreOutdoorSightseeing(d)): ActivityScore {
  const reasons: string[] = [];
  let score = 20 + 0.8 * (100 - outdoor.score);
  if (outdoor.score < 40) reasons.push('Poor outdoor weather makes indoor attractions the better choice');
  else if (outdoor.score >= 70) reasons.push('Good outdoor weather: indoor sightseeing has stiff competition');
  else reasons.push('Weather-independent');

  const severe = isThunderstorm(d.weatherCode) || isHeavySnow(d.weatherCode) || (d.windGustsMaxKmh ?? 0) >= 90;
  if (severe) {
    score *= 0.85;
    reasons.push('Severe weather may disrupt travel');
  }
  return { score: Math.round(score), available: true, reasons };
}

const toScore = (q: number | null): number => Math.round(100 * Math.max(0, Math.min(1, q ?? 0)));
