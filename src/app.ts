import { createSchema, createYoga } from 'graphql-yoga';
import { Repository } from './db/repository.js';
import type { Db } from './db/database.js';
import { typeDefs } from './graphql/schema.js';
import { resolvers, type GraphQLContext } from './graphql/resolvers.js';
import { ForecastService } from './services/forecastService.js';
import { LocationService } from './services/locationService.js';
import type { Logger, WeatherProvider } from './types.js';

export interface AppOptions {
  db: Db;
  client: WeatherProvider;
  ttlMs: number;
  days?: number;
  now?: () => Date;
  logger?: Logger;
}

/**
 * Builds the GraphQL app from its dependencies, so tests can pass in an
 * in-memory database, a fake Open-Meteo client and a fixed clock.
 */
export function createApp({ db, client, ttlMs, days = 7, now, logger }: AppOptions) {
  const repo = new Repository(db);
  const services: GraphQLContext['services'] = {
    locations: new LocationService({ repo, client }),
    forecasts: new ForecastService({ repo, client, ttlMs, days, now, logger }),
  };
  const yoga = createYoga({
    schema: createSchema<GraphQLContext>({ typeDefs, resolvers }),
    context: () => ({ services }),
    graphqlEndpoint: '/graphql',
    // `true` means Yoga's default console logger.
    logging: logger ?? true,
  });
  return { yoga, services, repo };
}
