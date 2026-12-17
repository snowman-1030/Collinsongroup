import type { Statement } from 'better-sqlite3';
import type { Db } from './database.js';
import type { DailyWeather, Location, StoredDailyWeather, StoredLocation } from '../types.js';

/** Row shapes exactly as SQLite returns them (snake_case). */
interface LocationRow {
  id: number;
  name: string;
  country: string | null;
  country_code: string | null;
  admin1: string | null;
  latitude: number;
  longitude: number;
  elevation_m: number | null;
  timezone: string;
  forecast_fetched_at: string | null;
}

interface DailyWeatherRow {
  date: string;
  weather_code: number | null;
  temp_max_c: number | null;
  temp_min_c: number | null;
  precipitation_mm: number | null;
  precipitation_probability_pct: number | null;
  snowfall_cm: number | null;
  snow_depth_m: number | null;
  wind_speed_max_kmh: number | null;
  wind_gusts_max_kmh: number | null;
  sunshine_s: number | null;
  daylight_s: number | null;
  wave_height_max_m: number | null;
  wave_period_max_s: number | null;
  swell_wave_height_max_m: number | null;
  swell_wave_period_max_s: number | null;
  fetched_at: string;
}

type DayInsert = DailyWeather & { locationId: number; fetchedAt: string };

/**
 * All SQL lives here. Services talk in plain camelCase objects.
 */
export class Repository {
  private readonly stmts: {
    locationByQuery: Statement<[string], LocationRow>;
    locationById: Statement<[number], LocationRow>;
    upsertLocation: Statement<[Location]>;
    insertQuery: Statement<[string, number, string]>;
    dailyWeather: Statement<[number, string, number], DailyWeatherRow>;
    upsertDay: Statement<[DayInsert]>;
    markFetched: Statement<[string, number]>;
  };

  constructor(private readonly db: Db) {
    this.stmts = {
      locationByQuery: db.prepare(`
        SELECT l.* FROM location_queries q JOIN locations l ON l.id = q.location_id
        WHERE q.query_key = ?`),
      locationById: db.prepare('SELECT * FROM locations WHERE id = ?'),
      upsertLocation: db.prepare(`
        INSERT INTO locations (id, name, country, country_code, admin1, latitude, longitude, elevation_m, timezone)
        VALUES (@id, @name, @country, @countryCode, @admin1, @latitude, @longitude, @elevationM, @timezone)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name, country = excluded.country, country_code = excluded.country_code,
          admin1 = excluded.admin1, latitude = excluded.latitude, longitude = excluded.longitude,
          elevation_m = excluded.elevation_m, timezone = excluded.timezone`),
      insertQuery: db.prepare(`
        INSERT OR REPLACE INTO location_queries (query_key, location_id, created_at) VALUES (?, ?, ?)`),
      dailyWeather: db.prepare(`
        SELECT * FROM daily_weather WHERE location_id = ? AND date >= ? ORDER BY date LIMIT ?`),
      upsertDay: db.prepare(`
        INSERT INTO daily_weather (
          location_id, date, weather_code, temp_max_c, temp_min_c, precipitation_mm,
          precipitation_probability_pct, snowfall_cm, snow_depth_m, wind_speed_max_kmh,
          wind_gusts_max_kmh, sunshine_s, daylight_s, wave_height_max_m, wave_period_max_s,
          swell_wave_height_max_m, swell_wave_period_max_s, fetched_at)
        VALUES (
          @locationId, @date, @weatherCode, @tempMaxC, @tempMinC, @precipitationMm,
          @precipitationProbabilityPct, @snowfallCm, @snowDepthM, @windSpeedMaxKmh,
          @windGustsMaxKmh, @sunshineS, @daylightS, @waveHeightMaxM, @wavePeriodMaxS,
          @swellWaveHeightMaxM, @swellWavePeriodMaxS, @fetchedAt)
        ON CONFLICT(location_id, date) DO UPDATE SET
          weather_code = excluded.weather_code, temp_max_c = excluded.temp_max_c,
          temp_min_c = excluded.temp_min_c, precipitation_mm = excluded.precipitation_mm,
          precipitation_probability_pct = excluded.precipitation_probability_pct,
          snowfall_cm = excluded.snowfall_cm, snow_depth_m = excluded.snow_depth_m,
          wind_speed_max_kmh = excluded.wind_speed_max_kmh,
          wind_gusts_max_kmh = excluded.wind_gusts_max_kmh, sunshine_s = excluded.sunshine_s,
          daylight_s = excluded.daylight_s, wave_height_max_m = excluded.wave_height_max_m,
          wave_period_max_s = excluded.wave_period_max_s,
          swell_wave_height_max_m = excluded.swell_wave_height_max_m,
          swell_wave_period_max_s = excluded.swell_wave_period_max_s,
          fetched_at = excluded.fetched_at`),
      markFetched: db.prepare('UPDATE locations SET forecast_fetched_at = ? WHERE id = ?'),
    };
  }

  findLocationByQuery(queryKey: string): StoredLocation | null {
    return toLocation(this.stmts.locationByQuery.get(queryKey));
  }

  findLocationById(id: number): StoredLocation | null {
    return toLocation(this.stmts.locationById.get(id));
  }

  /** Saves a geocoded location and remembers which query resolved to it. */
  saveLocation(location: Location, queryKey: string): StoredLocation {
    this.db.transaction(() => {
      this.stmts.upsertLocation.run(location);
      this.stmts.insertQuery.run(queryKey, location.id, new Date().toISOString());
    })();
    const saved = this.findLocationById(location.id);
    if (!saved) throw new Error(`Location ${location.id} missing right after insert`);
    return saved;
  }

  getDailyWeather(locationId: number, fromDate: string, limit: number): StoredDailyWeather[] {
    return this.stmts.dailyWeather.all(locationId, fromDate, limit).map(toDay);
  }

  /** Atomically writes a full forecast window and stamps the location as refreshed. */
  saveForecast(locationId: number, days: DailyWeather[], fetchedAt: string): void {
    this.db.transaction(() => {
      for (const day of days) this.stmts.upsertDay.run({ ...day, locationId, fetchedAt });
      this.stmts.markFetched.run(fetchedAt, locationId);
    })();
  }
}

function toLocation(row: LocationRow | undefined): StoredLocation | null {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    country: row.country,
    countryCode: row.country_code,
    admin1: row.admin1,
    latitude: row.latitude,
    longitude: row.longitude,
    elevationM: row.elevation_m,
    timezone: row.timezone,
    forecastFetchedAt: row.forecast_fetched_at,
  };
}

function toDay(row: DailyWeatherRow): StoredDailyWeather {
  return {
    date: row.date,
    weatherCode: row.weather_code,
    tempMaxC: row.temp_max_c,
    tempMinC: row.temp_min_c,
    precipitationMm: row.precipitation_mm,
    precipitationProbabilityPct: row.precipitation_probability_pct,
    snowfallCm: row.snowfall_cm,
    snowDepthM: row.snow_depth_m,
    windSpeedMaxKmh: row.wind_speed_max_kmh,
    windGustsMaxKmh: row.wind_gusts_max_kmh,
    sunshineS: row.sunshine_s,
    daylightS: row.daylight_s,
    waveHeightMaxM: row.wave_height_max_m,
    wavePeriodMaxS: row.wave_period_max_s,
    swellWaveHeightMaxM: row.swell_wave_height_max_m,
    swellWavePeriodMaxS: row.swell_wave_period_max_s,
    fetchedAt: row.fetched_at,
  };
}
