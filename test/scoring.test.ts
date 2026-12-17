import { test } from 'node:test';
import assert from 'node:assert/strict';
import { band, ramp } from '../src/scoring/helpers.js';
import {
  scoreIndoorSightseeing,
  scoreOutdoorSightseeing,
  scoreSkiing,
  scoreSurfing,
} from '../src/scoring/activities.js';
import { rankActivities } from '../src/services/rankingService.js';
import { day } from './fixtures.js';

test('ramp and band handle both directions and clamp', () => {
  assert.equal(ramp(5, 0, 10), 0.5);
  assert.equal(ramp(-1, 0, 10), 0);
  assert.equal(ramp(30, 50, 20), 2 / 3);
  assert.equal(band(20, [0, 16, 26, 36]), 1);
  assert.equal(band(8, [0, 16, 26, 36]), 0.5);
  assert.equal(band(40, [0, 16, 26, 36]), 0);
});

test('skiing: unavailable without snow, strong on a cold powder day, closed in a gale', () => {
  assert.deepEqual(scoreSkiing(day()).available, false);

  const powder = scoreSkiing(day({ tempMaxC: -5, snowDepthM: 1.2, snowfallCm: 20, weatherCode: 73 }));
  assert.ok(powder.score >= 90, `powder day scored ${powder.score}`);

  const slush = scoreSkiing(day({ tempMaxC: 9, snowDepthM: 0.3, snowfallCm: 0 }));
  assert.ok(slush.score < powder.score - 30, `slush ${slush.score} vs powder ${powder.score}`);

  const gale = scoreSkiing(day({ tempMaxC: -5, snowDepthM: 1.2, snowfallCm: 20, windGustsMaxKmh: 100 }));
  assert.equal(gale.score, 0);
  assert.ok(gale.reasons.some((r) => r.includes('lifts')));
});

test('surfing: unavailable inland, best with mid-size long-period swell and light wind', () => {
  assert.equal(scoreSurfing(day()).available, false);

  const good = scoreSurfing(day({ waveHeightMaxM: 1.6, swellWavePeriodMaxS: 13, windSpeedMaxKmh: 8 }));
  const flat = scoreSurfing(day({ waveHeightMaxM: 0.2, swellWavePeriodMaxS: 5, windSpeedMaxKmh: 8 }));
  const huge = scoreSurfing(day({ waveHeightMaxM: 6, swellWavePeriodMaxS: 16, windSpeedMaxKmh: 8 }));
  const blown = scoreSurfing(day({ waveHeightMaxM: 1.6, swellWavePeriodMaxS: 13, windSpeedMaxKmh: 50 }));

  assert.ok(good.score >= 90);
  assert.ok(flat.score < 20);
  assert.ok(huge.score < good.score);
  assert.ok(blown.score < good.score);
});

test('outdoor sightseeing prefers warm, dry, sunny days', () => {
  const nice = scoreOutdoorSightseeing(day());
  const wet = scoreOutdoorSightseeing(day({ precipitationMm: 15, sunshineS: 0, tempMaxC: 9 }));
  const storm = scoreOutdoorSightseeing(day({ weatherCode: 95 }));
  assert.ok(nice.score >= 80);
  assert.ok(wet.score < 30);
  assert.ok(storm.score < nice.score);
});

test('indoor sightseeing mirrors outdoor weather but never drops below its floor', () => {
  const niceDay = day();
  const wetDay = day({ precipitationMm: 15, sunshineS: 0, tempMaxC: 9 });
  assert.ok(scoreIndoorSightseeing(wetDay).score > scoreIndoorSightseeing(niceDay).score);
  assert.ok(scoreIndoorSightseeing(niceDay).score >= 20);
});

test('missing optional fields do not throw or produce NaN', () => {
  const sparse = day({ tempMaxC: null, sunshineS: null, daylightS: null, windSpeedMaxKmh: null, weatherCode: null });
  for (const fn of [scoreSkiing, scoreSurfing, scoreOutdoorSightseeing, scoreIndoorSightseeing]) {
    assert.ok(Number.isFinite(fn(sparse).score));
  }
});

test('rankActivities orders by weekly score and puts unavailable activities last', () => {
  const week = Array.from({ length: 7 }, (_, i) => day({ date: `2026-06-0${i + 1}` }));
  const rankings = rankActivities(week);
  assert.deepEqual(rankings.map((r) => r.rank), [1, 2, 3, 4]);
  assert.equal(rankings[0]?.activity, 'OUTDOOR_SIGHTSEEING');
  assert.deepEqual(rankings.slice(2).map((r) => r.available), [false, false]);
  assert.equal(rankings[0]?.days.length, 7);
});
