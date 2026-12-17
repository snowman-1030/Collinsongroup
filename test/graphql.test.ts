import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db/database.js';
import { FakeClient, silentLogger } from './fixtures.js';

/** Shape of the response to QUERY below. */
interface QueryResponse {
  data: {
    activityRankings: {
      location: { name: string; countryCode: string | null; timezone: string };
      forecast: { stale: boolean; dayCount: number; startDate: string | null; endDate: string | null };
      rankings: { rank: number; activity: string; score: number; available: boolean; days: { date: string }[] }[];
      weather: { date: string; tempMaxC: number | null; sunshineHours: number | null }[];
    };
  } | null;
  errors?: { message: string; extensions: { code: string } }[];
}

const QUERY = /* GraphQL */ `
  query ($place: String!, $countryCode: String) {
    activityRankings(place: $place, countryCode: $countryCode) {
      location { name countryCode timezone }
      forecast { stale dayCount startDate endDate }
      rankings { rank activity score rating available bestDay days { date score reasons } }
      weather { date tempMaxC sunshineHours }
    }
  }
`;

function build() {
  const client = new FakeClient();
  const { yoga } = createApp({
    db: openDatabase(':memory:'),
    client,
    ttlMs: 3_600_000,
    now: () => new Date('2026-06-01T09:00:00Z'),
    logger: silentLogger,
  });
  const run = async (variables: { place: string; countryCode?: string }): Promise<QueryResponse> => {
    const res = await yoga.fetch('http://test/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUERY, variables }),
    });
    return (await res.json()) as QueryResponse;
  };
  return { client, run };
}

test('returns ranked activities with daily breakdown for a place', async () => {
  const { run } = build();
  const { data, errors } = await run({ place: 'London' });
  assert.equal(errors, undefined);
  assert.ok(data);
  const r = data.activityRankings;
  assert.equal(r.location.name, 'London');
  assert.equal(r.forecast.dayCount, 7);
  assert.equal(r.forecast.stale, false);
  assert.equal(r.rankings.length, 4);
  assert.deepEqual(r.rankings.map((x) => x.rank), [1, 2, 3, 4]);
  for (const ranking of r.rankings) assert.equal(ranking.days.length, 7);
  assert.equal(r.weather[0]?.sunshineHours, 10);
});

test('geocodes once per distinct query, case- and whitespace-insensitive', async () => {
  const { client, run } = build();
  await run({ place: 'London' });
  await run({ place: '  lONDON ' });
  assert.equal(client.geocodeCalls, 1);
  assert.equal(client.forecastCalls, 1);
});

test('unknown place returns a typed error', async () => {
  const { run } = build();
  const { errors } = await run({ place: 'Nowhere-at-all' });
  assert.equal(errors?.[0]?.extensions.code, 'LOCATION_NOT_FOUND');
});

test('invalid input is rejected before calling upstream', async () => {
  const { client, run } = build();
  const { errors } = await run({ place: 'London', countryCode: 'GBR' });
  assert.equal(errors?.[0]?.extensions.code, 'BAD_USER_INPUT');
  assert.equal(client.geocodeCalls, 0);
});
