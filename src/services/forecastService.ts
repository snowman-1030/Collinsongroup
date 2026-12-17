import { UpstreamUnavailableError } from '../errors.js';
import type { Repository } from '../db/repository.js';
import type { Location, Logger, StoredDailyWeather, WeatherProvider } from '../types.js';

export interface ForecastResult {
  days: StoredDailyWeather[];
  fetchedAt: string | null;
  stale: boolean;
}

export interface ForecastServiceOptions {
  repo: Repository;
  client: WeatherProvider;
  ttlMs: number;
  days?: number;
  now?: () => Date;
  logger?: Pick<Logger, 'warn' | 'error'>;
}

/**
 * Read-through cache over Open-Meteo, stored in SQLite.
 *
 * A stored forecast is used as-is when both hold:
 *   1. it was fetched within the TTL, and
 *   2. it covers all of the next `days` local dates (a forecast fetched yesterday
 *      is missing the last day even if it's inside the TTL).
 * Otherwise we refresh it. If the refresh fails and we have any stored days, we
 * serve those marked `stale: true` rather than failing the request: a slightly
 * old forecast beats no answer. We only error when there's nothing to serve.
 *
 * Concurrent requests for the same location share one upstream call. That
 * protects this process only; running several instances would need a shared
 * lock or a scheduled refresher (see README).
 */
export class ForecastService {
  private readonly repo: Repository;
  private readonly client: WeatherProvider;
  private readonly ttlMs: number;
  private readonly days: number;
  private readonly now: () => Date;
  private readonly logger: Pick<Logger, 'warn' | 'error'>;
  private readonly inFlight = new Map<number, Promise<void>>();

  constructor({ repo, client, ttlMs, days = 7, now = () => new Date(), logger = console }: ForecastServiceOptions) {
    this.repo = repo;
    this.client = client;
    this.ttlMs = ttlMs;
    this.days = days;
    this.now = now;
    this.logger = logger;
  }

  async getForecast(location: Location): Promise<ForecastResult> {
    const today = localDate(this.now(), location.timezone);
    const stored = this.repo.getDailyWeather(location.id, today, this.days);
    const fetchedAt = this.repo.findLocationById(location.id)?.forecastFetchedAt ?? null;

    if (this.isFresh(fetchedAt, stored)) {
      return { days: stored, fetchedAt, stale: false };
    }

    try {
      await this.refreshOnce(location);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (stored.length > 0) {
        this.logger.warn(`Refresh failed for location ${location.id}; serving stale data: ${message}`);
        return { days: stored, fetchedAt, stale: true };
      }
      this.logger.error(`Refresh failed for location ${location.id} with no fallback: ${message}`);
      throw new UpstreamUnavailableError();
    }

    return {
      days: this.repo.getDailyWeather(location.id, today, this.days),
      fetchedAt: this.repo.findLocationById(location.id)?.forecastFetchedAt ?? null,
      stale: false,
    };
  }

  private isFresh(fetchedAt: string | null, stored: StoredDailyWeather[]): boolean {
    if (!fetchedAt || stored.length < this.days) return false;
    return this.now().getTime() - Date.parse(fetchedAt) < this.ttlMs;
  }

  private refreshOnce(location: Location): Promise<void> {
    let pending = this.inFlight.get(location.id);
    if (!pending) {
      pending = this.refresh(location).finally(() => this.inFlight.delete(location.id));
      this.inFlight.set(location.id, pending);
    }
    return pending;
  }

  private async refresh(location: Location): Promise<void> {
    const days = await this.client.getDailyForecast(location, this.days);
    if (days.length === 0) throw new Error('Open-Meteo returned no daily data');
    this.repo.saveForecast(location.id, days, this.now().toISOString());
  }
}

/** The calendar date (YYYY-MM-DD) it currently is at the location. */
export function localDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
