import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OpenMeteoClient } from '../src/openMeteo/client.js';
import { OpenMeteoError } from '../src/errors.js';
import { LONDON } from './fixtures.js';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const WEATHER = {
  daily: {
    time: ['2026-06-01', '2026-06-02'],
    weather_code: [1, 61],
    temperature_2m_max: [20, 15],
    temperature_2m_min: [10, 9],
    precipitation_sum: [0, 6.5],
    precipitation_probability_max: [5, 80],
    snowfall_sum: [0, 0],
    wind_speed_10m_max: [10, 30],
    wind_gusts_10m_max: [20, 55],
    sunshine_duration: [36000, 3600],
    daylight_duration: [57600, 57600],
  },
  hourly: {
    time: ['2026-06-01T00:00', '2026-06-01T12:00', '2026-06-02T00:00', '2026-06-02T12:00'],
    snow_depth: [0.1, 0.3, null, 0.2],
  },
};

const MARINE = {
  daily: {
    time: ['2026-06-01', '2026-06-02'],
    wave_height_max: [1.2, null],
    wave_period_max: [8, null],
    swell_wave_height_max: [0.9, null],
    swell_wave_period_max: [11, null],
  },
};

function fakeFetch(routes: Record<string, () => Response>) {
  const calls: URL[] = [];
  const impl = async (url: string | URL | Request): Promise<Response> => {
    calls.push(new URL(String(url)));
    const host = new URL(String(url)).host;
    const handler = routes[host];
    if (!handler) throw new Error(`unexpected host ${host}`);
    return handler();
  };
  return { impl: impl as typeof fetch, calls };
}

test('merges weather and marine by date and reduces hourly snow depth to a daily max', async () => {
  const { impl, calls } = fakeFetch({
    'api.open-meteo.com': () => json(WEATHER),
    'marine-api.open-meteo.com': () => json(MARINE),
  });
  const days = await new OpenMeteoClient({ fetchImpl: impl }).getDailyForecast(LONDON, 2);

  assert.equal(days.length, 2);
  const [first, second] = days;
  assert.ok(first && second);
  assert.equal(first.snowDepthM, 0.3); // max of 0.1 and 0.3
  assert.equal(second.snowDepthM, 0.2); // nulls ignored
  assert.equal(first.waveHeightMaxM, 1.2);
  assert.equal(first.swellWavePeriodMaxS, 11);
  assert.equal(second.waveHeightMaxM, null);
  assert.equal(second.precipitationMm, 6.5);

  const weatherCall = calls.find((u) => u.host === 'api.open-meteo.com');
  assert.equal(weatherCall?.searchParams.get('timezone'), 'Europe/London');
  assert.equal(weatherCall?.searchParams.get('elevation'), '25');
});

test('fails the whole forecast if the marine call fails, so nulls are never stored as "not coastal"', async () => {
  const { impl } = fakeFetch({
    'api.open-meteo.com': () => json(WEATHER),
    'marine-api.open-meteo.com': () => json({ error: true, reason: 'boom' }, 500),
  });
  await assert.rejects(new OpenMeteoClient({ fetchImpl: impl }).getDailyForecast(LONDON, 2), OpenMeteoError);
});

test('wraps network failures and invalid JSON as OpenMeteoError', async () => {
  const down = new OpenMeteoClient({ fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.geocode('London'), OpenMeteoError);

  const html = new OpenMeteoClient({ fetchImpl: async () => new Response('<html>oops</html>', { status: 200 }) });
  await assert.rejects(html.geocode('London'), OpenMeteoError);
});

test('geocode returns null when there are no results', async () => {
  const client = new OpenMeteoClient({ fetchImpl: async () => json({ generationtime_ms: 0.1 }) });
  assert.equal(await client.geocode('Nowhere'), null);
});
