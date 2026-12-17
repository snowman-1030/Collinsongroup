import { OpenMeteoError } from '../errors.js';
import type { DailyWeather, Location, WeatherProvider } from '../types.js';

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const MARINE_URL = 'https://marine-api.open-meteo.com/v1/marine';

const DAILY_WEATHER = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'precipitation_sum',
  'precipitation_probability_max',
  'snowfall_sum',
  'wind_speed_10m_max',
  'wind_gusts_10m_max',
  'sunshine_duration',
  'daylight_duration',
] as const;
const DAILY_MARINE = [
  'wave_height_max',
  'wave_period_max',
  'swell_wave_height_max',
  'swell_wave_period_max',
] as const;

type Series = (number | null)[];

/** The subset of Open-Meteo's response shapes we rely on. */
interface GeocodingResponse {
  results?: {
    id: number;
    name: string;
    latitude: number;
    longitude: number;
    elevation?: number;
    timezone?: string;
    country?: string;
    country_code?: string;
    admin1?: string;
  }[];
}

interface ForecastResponse {
  daily: { time: string[] } & Partial<Record<(typeof DAILY_WEATHER)[number], Series>>;
  hourly?: { time: string[]; snow_depth?: Series };
}

interface MarineResponse {
  daily?: { time: string[] } & Partial<Record<(typeof DAILY_MARINE)[number], Series>>;
}

type Params = Record<string, string | number>;

/**
 * Thin wrapper over the three Open-Meteo endpoints we use. It converts their
 * column-oriented responses into one plain object per local date, and does nothing else.
 */
export class OpenMeteoClient implements WeatherProvider {
  private readonly timeoutMs: number;
  private readonly fetch: typeof globalThis.fetch;

  constructor({ timeoutMs = 8_000, fetchImpl = globalThis.fetch }: { timeoutMs?: number; fetchImpl?: typeof globalThis.fetch } = {}) {
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
  }

  /** Returns the best match for a place name, or null if there is none. */
  async geocode(name: string, countryCode?: string | null): Promise<Location | null> {
    const params: Params = { name, count: 1, language: 'en', format: 'json' };
    if (countryCode) params.countryCode = countryCode.toUpperCase();
    const body = await this.get<GeocodingResponse>(GEOCODING_URL, params);
    const hit = body.results?.[0];
    if (!hit) return null;
    return {
      id: hit.id,
      name: hit.name,
      country: hit.country ?? null,
      countryCode: hit.country_code ?? null,
      admin1: hit.admin1 ?? null,
      latitude: hit.latitude,
      longitude: hit.longitude,
      elevationM: hit.elevation ?? null,
      timezone: hit.timezone ?? 'UTC',
    };
  }

  /**
   * Fetches `days` days of weather and marine data starting today (local time).
   * Both calls must succeed. If the marine call failed and we stored nulls, every
   * coastal town would look "not coastal" until the next refresh, so we fail the
   * whole refresh and the caller can fall back to the previous forecast.
   */
  async getDailyForecast(location: Location, days: number): Promise<DailyWeather[]> {
    const base: Params = {
      latitude: location.latitude,
      longitude: location.longitude,
      timezone: location.timezone,
      forecast_days: days,
    };
    const [weather, marine] = await Promise.all([
      this.get<ForecastResponse>(FORECAST_URL, {
        ...base,
        daily: DAILY_WEATHER.join(','),
        hourly: 'snow_depth', // only published hourly; we reduce it to a daily max below
        // Use the town's own elevation for downscaling rather than the coarse grid
        // cell's. This matters a lot for snow in mountain towns.
        ...(location.elevationM != null && { elevation: location.elevationM }),
      }),
      this.get<MarineResponse>(MARINE_URL, { ...base, daily: DAILY_MARINE.join(',') }),
    ]);

    if (!Array.isArray(weather.daily?.time)) {
      throw new OpenMeteoError('Forecast response has no daily data');
    }
    const snowDepthByDate = maxByDate(weather.hourly?.time, weather.hourly?.snow_depth);
    const marineByDate = indexByDate(marine.daily);
    const d = weather.daily;
    const at = (series: Series | undefined, i: number) => series?.[i] ?? null;

    return d.time.map((date, i) => {
      const m = marineByDate.get(date);
      return {
        date,
        weatherCode: at(d.weather_code, i),
        tempMaxC: at(d.temperature_2m_max, i),
        tempMinC: at(d.temperature_2m_min, i),
        precipitationMm: at(d.precipitation_sum, i),
        precipitationProbabilityPct: at(d.precipitation_probability_max, i),
        snowfallCm: at(d.snowfall_sum, i),
        snowDepthM: snowDepthByDate.get(date) ?? null,
        windSpeedMaxKmh: at(d.wind_speed_10m_max, i),
        windGustsMaxKmh: at(d.wind_gusts_10m_max, i),
        sunshineS: at(d.sunshine_duration, i),
        daylightS: at(d.daylight_duration, i),
        waveHeightMaxM: m?.wave_height_max ?? null,
        wavePeriodMaxS: m?.wave_period_max ?? null,
        swellWaveHeightMaxM: m?.swell_wave_height_max ?? null,
        swellWavePeriodMaxS: m?.swell_wave_period_max ?? null,
      };
    });
  }

  private async get<T>(url: string, params: Params): Promise<T> {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) qs.append(key, String(value));
    let res: Response;
    try {
      res = await this.fetch(`${url}?${qs}`, { signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (cause) {
      throw new OpenMeteoError(`Request to ${url} failed: ${(cause as Error).message}`, { cause });
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new OpenMeteoError(`Open-Meteo responded ${res.status} for ${url}: ${detail.slice(0, 200)}`);
    }
    try {
      return (await res.json()) as T;
    } catch (cause) {
      throw new OpenMeteoError(`Open-Meteo returned invalid JSON for ${url}`, { cause });
    }
  }
}

function maxByDate(times: string[] = [], values: Series = []): Map<string, number> {
  const out = new Map<string, number>();
  times.forEach((t, i) => {
    const v = values[i];
    if (v == null) return;
    const date = t.slice(0, 10);
    out.set(date, Math.max(out.get(date) ?? -Infinity, v));
  });
  return out;
}

type MarineDay = Partial<Record<(typeof DAILY_MARINE)[number], number | null>>;

function indexByDate(daily: MarineResponse['daily']): Map<string, MarineDay> {
  const out = new Map<string, MarineDay>();
  if (!daily?.time) return out;
  daily.time.forEach((date, i) => {
    const row: MarineDay = {};
    for (const key of DAILY_MARINE) row[key] = daily[key]?.[i] ?? null;
    out.set(date, row);
  });
  return out;
}
