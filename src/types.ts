/** A geocoded place. `id` is Open-Meteo's geocoding id (a GeoNames id). */
export interface Location {
  id: number;
  name: string;
  country: string | null;
  countryCode: string | null;
  admin1: string | null;
  latitude: number;
  longitude: number;
  elevationM: number | null;
  timezone: string;
}

export interface StoredLocation extends Location {
  /** ISO-8601 UTC time of the last successful refresh, or null if never fetched. */
  forecastFetchedAt: string | null;
}

/**
 * One local calendar day of weather at a location. Every metric is nullable:
 * Open-Meteo may omit a variable, and marine fields are null away from the coast.
 */
export interface DailyWeather {
  date: string;
  weatherCode: number | null;
  tempMaxC: number | null;
  tempMinC: number | null;
  precipitationMm: number | null;
  precipitationProbabilityPct: number | null;
  snowfallCm: number | null;
  snowDepthM: number | null;
  windSpeedMaxKmh: number | null;
  windGustsMaxKmh: number | null;
  sunshineS: number | null;
  daylightS: number | null;
  waveHeightMaxM: number | null;
  wavePeriodMaxS: number | null;
  swellWaveHeightMaxM: number | null;
  swellWavePeriodMaxS: number | null;
}

export interface StoredDailyWeather extends DailyWeather {
  fetchedAt: string;
}

export const ACTIVITIES = ['SKIING', 'SURFING', 'OUTDOOR_SIGHTSEEING', 'INDOOR_SIGHTSEEING'] as const;
export type Activity = (typeof ACTIVITIES)[number];

export type Rating = 'POOR' | 'FAIR' | 'GOOD' | 'EXCELLENT';

export interface ActivityScore {
  /** 0–100 */
  score: number;
  /** False when the activity isn't possible at all that day (no snow, not coastal). */
  available: boolean;
  reasons: string[];
}

/** The upstream weather source. Implemented by OpenMeteoClient; faked in tests. */
export interface WeatherProvider {
  geocode(name: string, countryCode?: string | null): Promise<Location | null>;
  getDailyForecast(location: Location, days: number): Promise<DailyWeather[]>;
}

/** Matches GraphQL Yoga's logger shape, so one logger can be shared. */
export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}
