# Activity Forecast Service

A GraphQL service that takes a city or town and ranks how good the next 7 days
will be for **skiing**, **surfing**, **outdoor sightseeing** and **indoor
sightseeing**, using [Open-Meteo](https://open-meteo.com) data stored in SQLite.

```bash
npm install
npm run build        # compile TypeScript to dist/
npm start            # http://localhost:4000/graphql (GraphiQL in the browser)
npm run dev          # run from source with reload (tsx)
npm test             # builds, then runs 23 tests; no network needed
npm run typecheck    # tsc --noEmit
```

Written in TypeScript (`strict`, `noUncheckedIndexedAccess`). Requires Node ≥ 18.17. Config by environment variable: `PORT`, `DB_PATH`
(default `data/forecast.db`), `FORECAST_TTL_MINUTES` (default 180), `UPSTREAM_TIMEOUT_MS`.

## Example

```graphql
{
  activityRankings(place: "Biarritz") {
    location { name country timezone }
    forecast { fetchedAt stale startDate endDate }
    rankings {
      rank activity score rating available bestDay summary
      days { date score rating reasons }
    }
  }
}
```

Real output, trimmed (16 Dec 2026):

```
London    OUTDOOR_SIGHTSEEING=60  INDOOR_SIGHTSEEING=52  SKIING=0   SURFING=0
Chamonix  INDOOR_SIGHTSEEING=61   OUTDOOR_SIGHTSEEING=47 SKIING=28  SURFING=0
Biarritz  INDOOR_SIGHTSEEING=66   SURFING=38  OUTDOOR_SIGHTSEEING=38  SKIING=0
Paris, US OUTDOOR_SIGHTSEEING=93  INDOOR_SIGHTSEEING=26  SKIING=0   SURFING=0
```

Use `countryCode: "US"` to choose between places with the same name. Errors
come back with a code clients can act on: `LOCATION_NOT_FOUND`, `BAD_USER_INPUT`
or `UPSTREAM_UNAVAILABLE`.

## How it works

```
GraphQL resolver
  ├─ LocationService   name → location        (geocode once per distinct query, stored for good)
  ├─ ForecastService   location → 7 days      (read-through cache in SQLite, TTL + coverage check)
  └─ rankActivities    days → scores/ranks    (pure functions, computed on every read)
OpenMeteoClient        geocoding + forecast + marine APIs, timeouts, response reshaping
Repository             all SQL
```

### Key decisions

**1. Store raw weather, compute scores when read.** The database holds one row
per (location, local date) of the weather variables we use, never scores.
Scoring 4 activities × 7 days takes microseconds, and the scoring rules are
the part of this system most likely to change. Computing scores on read means
a rule change ships with no migration, backfill or cache flush. The cost is
that any new weather variable needs a schema change and a refetch. That's
acceptable, because it happens far less often than tuning.

**2. Refresh policy: read-through cache with two freshness conditions.** A stored
forecast is served only if it was fetched within the TTL (3 h, about how often
Open-Meteo's models update) **and** it still covers 7 days starting from
*today in the location's time zone*. The second condition matters: a forecast
fetched at 23:00 is short by a day at 00:01, even though it's well inside the
TTL. Dates are always local to the place. "Next 7 days" for Sydney and for
Los Angeles start on different calendar days.

**3. Prefer stale data to an error.** If Open-Meteo fails or times out and we
have stored data, we serve it with `forecast.stale: true` and the original
`fetchedAt`. A slightly old forecast is far more useful than an error. We only
return `UPSTREAM_UNAVAILABLE` when there's nothing stored at all.

**4. One upstream call per location at a time.** Concurrent requests for the
same place share one in-flight refresh (tested with 10 parallel requests).
Each refresh writes the whole window in a single transaction, so readers never
see a partly updated forecast.

**5. Weather and marine data are fetched together, and both must succeed.**
Surfing uses Open-Meteo's marine API. I checked it: inland points return
`null` waves, and coastal towns whose geocoded point is on land still get the
nearest sea cell (Biarritz, Newquay and Lisbon all do; London and Paris return
null). So `null` reliably means "not coastal", and surfing comes back
`available: false` rather than a misleading 0. Because `null` carries meaning,
a failed marine call must not be stored as nulls, so it fails the whole refresh.

**6. Scoring: gates for hard constraints, weighted averages for preferences.**
Every rule follows the same pattern. Hard constraints multiply the score
towards zero: no snow cover, no rideable waves, gusts strong enough to close
lifts, lightning. Soft preferences are weighted 0–1 sub-scores built from
`ramp` and `band` (trapezoid) helpers: temperature comfort, swell period, rain,
sunshine. All thresholds are named constants at the top of each scorer in
[src/scoring/activities.ts](src/scoring/activities.ts), with comments, so a
domain expert can tune them without reading the logic. They are reasoned
judgement calls, not research. Each day also returns short `reasons` so a
client can explain a score rather than just show a number.

**7. Weekly score = mean of daily scores, with `bestDay` alongside.** The mean
answers "how good is this week for X". `bestDay` answers "when should I go",
which is what someone planning a single ski day actually wants.
Activities that aren't possible at all rank last regardless of score.

**8. SQLite (better-sqlite3).** No extra service to run, real SQL and
transactions, and the data survives restarts. The repository is the only code
that writes SQL, so moving to Postgres means rewriting one file. Note:
`better-sqlite3` is pinned to v11 because v12 needs Node ≥ 20.

## Assumptions (questions I'd normally take to a PM)

| Question | Assumption I went with |
|---|---|
| "Rank how good the next 7 days are for each activity": rank the **activities** against each other, or rank the **days** within each activity? | Both. Activities are ranked by weekly score, and each activity carries per-day scores plus `bestDay`. That covers "what should I do this week" and "which day should I do it". |
| How should indoor sightseeing be scored, given museums don't care about weather? | Scored *relative to outdoor conditions*: `20 + 0.8 × (100 − outdoor)`. My first version had a floor of 50, so indoor was "good" every day and ranked #1 almost everywhere, which made the ranking meaningless. I'd want PM input on what users actually expect here. |
| Ambiguous names ("Paris", "Springfield")? | Take Open-Meteo's top match (most prominent), return the resolved `location` so the client can show it, and accept an optional `countryCode`. A fuller answer is a `searchLocations` query plus lookup by id. |
| Who's the audience: a casual traveller or an enthusiast? | A casual traveller. Surf scoring favours 0.9–2.5 m waves, and big swell scores lower even though experts would love it. |
| What does "next 7 days" mean? | Today plus 6 days, in the location's local time zone. |
| Units? | Metric throughout. Conversion is a presentation concern. |

## Known limitations (honest list)

- **Skiing uses snow at the town's elevation, not the slopes.** This is the
  biggest one. Chamonix (town 1,060 m) shows about 11 cm of snow this week. At
  2,400 m Open-Meteo models about 1 m. I already pass the town's own elevation
  instead of the grid cell's, which helps, but a valley town is still not a ski
  area. The proper fix is product-level: either accept ski resorts (with
  top/base elevations) as a separate input, or keep a resort table near each
  town and score at mid-mountain elevation. I didn't fake this with a heuristic
  such as "+1,000 m".
- **Surf ignores wind direction and swell direction.** Offshore vs onshore wind
  and swell vs beach orientation matter as much as size, but they need each
  break's orientation, which we don't have. Size, period and wind strength only.
- **Lookups that find nothing aren't cached**, so a misspelling calls Open-Meteo every time.
- **Single-instance concurrency control.** Request sharing is in-process.

## What I'd do next

1. **Scheduled refresh for popular locations.** Keep the read-through path, but
   add a job that refreshes recently queried locations just before they expire,
   so users rarely wait on Open-Meteo. With several instances, move to Postgres
   and claim refreshes with `SELECT … FOR UPDATE SKIP LOCKED` (or a queue) so
   instances don't duplicate work.
2. **Observability.** Cache hit/miss/stale counters, upstream latency and error
   rate, and structured logs. A stale-serve rate is the alert that matters.
3. **Calibrate the scoring** against real feedback (thumbs up/down on days),
   and version the rules so scores can be explained after they change.
4. **Weight near days more heavily**, since day-6 forecasts are much less
   reliable than tomorrow's. I left this out to keep the weekly score easy to explain.
5. Prune past `daily_weather` rows (currently kept; they're tiny, but unbounded).
6. GraphQL complexity limits and rate limiting before going public, and generated
   resolver types (GraphQL Code Generator) once the schema grows beyond one query.

## Layout

```
src/
  index.ts                 server bootstrap
  app.ts                   builds the GraphQL app from its dependencies (used by tests)
  types.ts                 domain types: Location, DailyWeather, ActivityScore, WeatherProvider
  config.ts, errors.ts
  db/database.ts           schema
  db/repository.ts         all SQL; typed row ↔ domain mapping
  openMeteo/client.ts      Open-Meteo HTTP and response reshaping
  services/locationService.ts
  services/forecastService.ts   caching and refresh policy
  services/rankingService.ts    daily scores → weekly ranking
  scoring/helpers.ts, scoring/activities.ts
  graphql/schema.ts, graphql/resolvers.ts
test/                      scoring rules, cache behaviour, Open-Meteo reshaping,
                           end-to-end GraphQL (fake upstream, fixed clock; no network)
```
