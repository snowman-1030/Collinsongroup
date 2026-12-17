import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/database.js';
import { Repository } from '../src/db/repository.js';
import { ForecastService, localDate } from '../src/services/forecastService.js';
import { FakeClient, LONDON, hasCode, silentLogger } from './fixtures.js';

const HOUR = 3_600_000;

function setup() {
  const repo = new Repository(openDatabase(':memory:'));
  repo.saveLocation(LONDON, 'london|');
  const client = new FakeClient();
  const clock = { t: new Date('2026-06-01T09:00:00Z') };
  const service = new ForecastService({
    repo,
    client,
    ttlMs: 3 * HOUR,
    now: () => clock.t,
    logger: silentLogger,
  });
  const advance = (ms: number) => (clock.t = new Date(clock.t.getTime() + ms));
  return { repo, client, service, advance };
}

test('first request fetches and stores; repeat within TTL is served from storage', async () => {
  const { client, service } = setup();
  const first = await service.getForecast(LONDON);
  const second = await service.getForecast(LONDON);
  assert.equal(client.forecastCalls, 1);
  assert.equal(first.days.length, 7);
  assert.equal(second.stale, false);
  assert.equal(second.days[0]?.date, '2026-06-01');
});

test('refreshes once the TTL has expired', async () => {
  const { client, service, advance } = setup();
  await service.getForecast(LONDON);
  advance(3 * HOUR + 1);
  await service.getForecast(LONDON);
  assert.equal(client.forecastCalls, 2);
});

test('refreshes within TTL when the stored window no longer covers 7 days', async () => {
  const { client, service, advance } = setup();
  await service.getForecast(LONDON);
  advance(16 * HOUR); // past local midnight: the stored window is now short by a day
  client.today = '2026-06-02';
  const result = await service.getForecast(LONDON);
  assert.equal(client.forecastCalls, 2);
  assert.equal(result.days[0]?.date, '2026-06-02');
  assert.equal(result.days.length, 7);
});

test('serves stale data when the upstream fails and something is stored', async () => {
  const { client, service, advance } = setup();
  await service.getForecast(LONDON);
  advance(4 * HOUR);
  client.fail = true;
  const result = await service.getForecast(LONDON);
  assert.equal(result.stale, true);
  assert.equal(result.days.length, 7);
});

test('raises UPSTREAM_UNAVAILABLE when the upstream fails and nothing is stored', async () => {
  const { client, service } = setup();
  client.fail = true;
  await assert.rejects(service.getForecast(LONDON), hasCode('UPSTREAM_UNAVAILABLE'));
});

test('concurrent requests for one location share a single upstream call', async () => {
  const { client, service } = setup();
  await Promise.all(Array.from({ length: 10 }, () => service.getForecast(LONDON)));
  assert.equal(client.forecastCalls, 1);
});

test('localDate uses the location time zone, not the server one', () => {
  const instant = new Date('2026-06-01T23:30:00Z');
  assert.equal(localDate(instant, 'Europe/London'), '2026-06-02');
  assert.equal(localDate(instant, 'America/New_York'), '2026-06-01');
});
