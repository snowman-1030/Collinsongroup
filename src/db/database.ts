import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

/**
 * Schema notes
 * - We store raw daily weather, never activity scores. Scores are cheap to compute
 *   and the scoring rules are the part most likely to change, so deriving them on
 *   read means a rule change needs no backfill or cache flush.
 * - One row per (location, local date), upserted on every refresh. A refresh
 *   always replaces the whole 7-day window in one transaction, so readers never
 *   see a half-updated forecast.
 * - location_queries maps normalised user input ("paris|fr") to a location, so
 *   geocoding happens once per distinct query. Place coordinates don't change,
 *   so this mapping has no expiry.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS locations (
  id                  INTEGER PRIMARY KEY,  -- Open-Meteo geocoding id (GeoNames id)
  name                TEXT    NOT NULL,
  country             TEXT,
  country_code        TEXT,
  admin1              TEXT,
  latitude            REAL    NOT NULL,
  longitude           REAL    NOT NULL,
  elevation_m         REAL,
  timezone            TEXT    NOT NULL,
  forecast_fetched_at TEXT                  -- ISO-8601 UTC; NULL = never fetched
);

CREATE TABLE IF NOT EXISTS location_queries (
  query_key   TEXT    PRIMARY KEY,
  location_id INTEGER NOT NULL REFERENCES locations(id),
  created_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_weather (
  location_id                   INTEGER NOT NULL REFERENCES locations(id),
  date                          TEXT    NOT NULL,  -- local calendar date at the location
  weather_code                  INTEGER,           -- WMO code
  temp_max_c                    REAL,
  temp_min_c                    REAL,
  precipitation_mm              REAL,
  precipitation_probability_pct REAL,
  snowfall_cm                   REAL,
  snow_depth_m                  REAL,              -- daily max of hourly modelled depth
  wind_speed_max_kmh            REAL,
  wind_gusts_max_kmh            REAL,
  sunshine_s                    REAL,
  daylight_s                    REAL,
  wave_height_max_m             REAL,              -- NULL when the place isn't coastal
  wave_period_max_s             REAL,
  swell_wave_height_max_m       REAL,
  swell_wave_period_max_s       REAL,
  fetched_at                    TEXT    NOT NULL,
  PRIMARY KEY (location_id, date)
);
`;

export function openDatabase(dbPath: string): Db {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}
