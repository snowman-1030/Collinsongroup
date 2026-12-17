import type { DailyWeather, Location, Logger, WeatherProvider } from '../src/types.js';

export const LONDON: Location = {
  id: 2643743,
  name: 'London',
  country: 'United Kingdom',
  countryCode: 'GB',
  admin1: 'England',
  latitude: 51.50853,
  longitude: -0.12574,
  elevationM: 25,
  timezone: 'Europe/London',
};

/** A pleasant, dry, mild inland day. Override fields per test. */
export function day(overrides: Partial<DailyWeather> = {}): DailyWeather {
  return {
    date: '2026-06-01',
    weatherCode: 1,
    tempMaxC: 22,
    tempMinC: 13,
    precipitationMm: 0,
    precipitationProbabilityPct: 5,
    snowfallCm: 0,
    snowDepthM: 0,
    windSpeedMaxKmh: 12,
    windGustsMaxKmh: 25,
    sunshineS: 10 * 3600,
    daylightS: 14 * 3600,
    waveHeightMaxM: null,
    wavePeriodMaxS: null,
    swellWaveHeightMaxM: null,
    swellWavePeriodMaxS: null,
    ...overrides,
  };
}

export function datesFrom(start: string, n: number): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  for (let i = 0; i < n; i++) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Fake Open-Meteo client that counts calls and can be told to fail. */
export class FakeClient implements WeatherProvider {
  geocodeCalls = 0;
  forecastCalls = 0;
  fail = false;
  today = '2026-06-01';

  constructor(
    private readonly location: Location = LONDON,
    private readonly dayOverrides: Partial<DailyWeather> = {},
  ) {}

  async geocode(name: string): Promise<Location | null> {
    this.geocodeCalls++;
    return name.toLowerCase().startsWith('nowhere') ? null : this.location;
  }

  async getDailyForecast(_location: Location, days: number): Promise<DailyWeather[]> {
    this.forecastCalls++;
    await new Promise((r) => setTimeout(r, 5));
    if (this.fail) throw new Error('simulated upstream outage');
    return datesFrom(this.today, days).map((date) => day({ date, ...this.dayOverrides }));
  }
}

const noop = (): void => {};
export const silentLogger: Logger = { debug: noop, info: noop, warn: noop, error: noop };

/** Narrows an unknown error to one carrying a GraphQL extensions code. */
export const hasCode = (code: string) => (err: unknown): boolean =>
  (err as { extensions?: { code?: string } }).extensions?.code === code;
