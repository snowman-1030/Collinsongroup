const int = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const config = {
  port: int(process.env.PORT, 4000),
  dbPath: process.env.DB_PATH ?? 'data/forecast.db',
  // Open-Meteo's models update roughly every 1–6 hours, so refetching more often
  // than this buys almost nothing. Override with FORECAST_TTL_MINUTES.
  forecastTtlMs: int(process.env.FORECAST_TTL_MINUTES, 180) * 60_000,
  forecastDays: 7,
  upstreamTimeoutMs: int(process.env.UPSTREAM_TIMEOUT_MS, 8_000),
} as const;
