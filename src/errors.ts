import { GraphQLError } from 'graphql';

/** Errors that are safe and useful to show to API clients. */
export class LocationNotFoundError extends GraphQLError {
  constructor(place: string) {
    super(`No city or town found matching "${place}".`, {
      extensions: { code: 'LOCATION_NOT_FOUND' },
    });
  }
}

export class UpstreamUnavailableError extends GraphQLError {
  constructor(message = 'Weather data is temporarily unavailable. Please retry shortly.') {
    super(message, { extensions: { code: 'UPSTREAM_UNAVAILABLE' } });
  }
}

export class InvalidInputError extends GraphQLError {
  constructor(message: string) {
    super(message, { extensions: { code: 'BAD_USER_INPUT' } });
  }
}

/** Internal: a failed call to Open-Meteo. Never shown to clients as-is. */
export class OpenMeteoError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'OpenMeteoError';
  }
}
