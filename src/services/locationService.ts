import { InvalidInputError, LocationNotFoundError, OpenMeteoError, UpstreamUnavailableError } from '../errors.js';
import type { Repository } from '../db/repository.js';
import type { StoredLocation, WeatherProvider } from '../types.js';

/**
 * Resolves free-text place names to a stored location. We geocode once per
 * distinct (name, country) query and then remember the answer.
 */
export class LocationService {
  private readonly repo: Repository;
  private readonly client: WeatherProvider;

  constructor({ repo, client }: { repo: Repository; client: WeatherProvider }) {
    this.repo = repo;
    this.client = client;
  }

  async resolve(place: string, countryCode?: string | null): Promise<StoredLocation> {
    const name = (place ?? '').trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 100) {
      throw new InvalidInputError('place must be between 2 and 100 characters.');
    }
    if (countryCode != null && !/^[A-Za-z]{2}$/.test(countryCode)) {
      throw new InvalidInputError('countryCode must be a two-letter ISO 3166-1 code, e.g. "GB".');
    }

    const key = queryKey(name, countryCode);
    const cached = this.repo.findLocationByQuery(key);
    if (cached) return cached;

    let hit;
    try {
      hit = await this.client.geocode(name, countryCode);
    } catch (err) {
      if (err instanceof OpenMeteoError) throw new UpstreamUnavailableError();
      throw err;
    }
    // Lookups that find nothing aren't cached: a typo shouldn't stay stored forever.
    // If misses became a real load issue we'd cache them briefly.
    if (!hit) throw new LocationNotFoundError(name);
    return this.repo.saveLocation(hit, key);
  }
}

export function queryKey(name: string, countryCode?: string | null): string {
  return `${name.toLowerCase()}|${(countryCode ?? '').toLowerCase()}`;
}
