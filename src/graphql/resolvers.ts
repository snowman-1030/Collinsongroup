import { rankActivities, type ActivityRanking } from '../services/rankingService.js';
import type { ForecastService } from '../services/forecastService.js';
import type { LocationService } from '../services/locationService.js';
import type { StoredDailyWeather, StoredLocation } from '../types.js';

export interface GraphQLContext {
  services: {
    locations: LocationService;
    forecasts: ForecastService;
  };
}

interface ActivityRankingsArgs {
  place: string;
  countryCode?: string | null;
}

/** What the activityRankings resolver returns; field resolvers below fill in the rest. */
interface ActivityRankingsResult {
  location: StoredLocation;
  forecast: {
    fetchedAt: string | null;
    stale: boolean;
    startDate: string | null;
    endDate: string | null;
    dayCount: number;
  };
  rankings: ActivityRanking[];
  weather: StoredDailyWeather[];
}

export const resolvers = {
  Query: {
    async activityRankings(
      _parent: unknown,
      { place, countryCode }: ActivityRankingsArgs,
      { services }: GraphQLContext,
    ): Promise<ActivityRankingsResult> {
      const location = await services.locations.resolve(place, countryCode);
      const forecast = await services.forecasts.getForecast(location);
      const { days } = forecast;
      return {
        location,
        forecast: {
          fetchedAt: forecast.fetchedAt,
          stale: forecast.stale,
          startDate: days[0]?.date ?? null,
          endDate: days.at(-1)?.date ?? null,
          dayCount: days.length,
        },
        rankings: rankActivities(days),
        weather: days,
      };
    },
  },
  Location: {
    region: (loc: StoredLocation): string | null => loc.admin1,
  },
  DailyWeather: {
    sunshineHours: (d: StoredDailyWeather): number | null =>
      d.sunshineS == null ? null : Math.round((d.sunshineS / 3600) * 10) / 10,
  },
};
