export const typeDefs = /* GraphQL */ `
  type Query {
    """
    Ranks how good the next 7 days (starting today, local time at the place) are
    for each activity. Rankings are ordered best first.
    """
    activityRankings(
      "City or town name, e.g. \\"Chamonix\\"."
      place: String!
      "Optional ISO 3166-1 alpha-2 code to pick between places with the same name, e.g. \\"US\\" for Paris, Texas."
      countryCode: String
    ): ActivityRankings!
  }

  type ActivityRankings {
    "The place the query resolved to. Check this: an ambiguous name resolves to the most prominent match."
    location: Location!
    forecast: ForecastInfo!
    rankings: [ActivityRanking!]!
    "The underlying daily weather, for clients that want to show their own detail."
    weather: [DailyWeather!]!
  }

  type Location {
    name: String!
    region: String
    country: String
    countryCode: String
    latitude: Float!
    longitude: Float!
    elevationM: Float
    timezone: String!
  }

  type ForecastInfo {
    "When this forecast was fetched from Open-Meteo (ISO-8601 UTC)."
    fetchedAt: String
    "True when a refresh failed and an older stored forecast is being served instead."
    stale: Boolean!
    startDate: String
    endDate: String
    "Fewer than 7 only if a refresh failed and the stored forecast doesn't cover the full window."
    dayCount: Int!
  }

  enum Activity {
    SKIING
    SURFING
    OUTDOOR_SIGHTSEEING
    INDOOR_SIGHTSEEING
  }

  enum Rating {
    POOR
    FAIR
    GOOD
    EXCELLENT
  }

  type ActivityRanking {
    "1 = best activity for this place this week."
    rank: Int!
    activity: Activity!
    "Mean of the daily scores, 0–100."
    score: Int!
    rating: Rating!
    "False when the activity isn't possible here at all this week, e.g. surfing inland."
    available: Boolean!
    "The highest-scoring date, if any day scores above zero."
    bestDay: String
    summary: String!
    days: [DayScore!]!
  }

  type DayScore {
    date: String!
    score: Int!
    rating: Rating!
    available: Boolean!
    "Short, human-readable factors behind the score."
    reasons: [String!]!
  }

  type DailyWeather {
    date: String!
    weatherCode: Int
    tempMaxC: Float
    tempMinC: Float
    precipitationMm: Float
    precipitationProbabilityPct: Float
    snowfallCm: Float
    snowDepthM: Float
    windSpeedMaxKmh: Float
    windGustsMaxKmh: Float
    sunshineHours: Float
    waveHeightMaxM: Float
    swellWavePeriodMaxS: Float
  }
`;
