import {
  scoreIndoorSightseeing,
  scoreOutdoorSightseeing,
  scoreSkiing,
  scoreSurfing,
} from '../scoring/activities.js';
import { ACTIVITIES, type Activity, type ActivityScore, type DailyWeather, type Rating } from '../types.js';

export interface DayScore extends ActivityScore {
  date: string;
  rating: Rating;
}

export interface ActivityRanking {
  rank: number;
  activity: Activity;
  score: number;
  rating: Rating;
  available: boolean;
  bestDay: string | null;
  summary: string;
  days: DayScore[];
}

export function rating(score: number): Rating {
  if (score >= 75) return 'EXCELLENT';
  if (score >= 50) return 'GOOD';
  if (score >= 25) return 'FAIR';
  return 'POOR';
}

function scoreDay(day: DailyWeather): Record<Activity, ActivityScore> {
  const outdoor = scoreOutdoorSightseeing(day);
  return {
    SKIING: scoreSkiing(day),
    SURFING: scoreSurfing(day),
    OUTDOOR_SIGHTSEEING: outdoor,
    INDOOR_SIGHTSEEING: scoreIndoorSightseeing(day, outdoor),
  };
}

/**
 * Turns daily weather into a ranked list of activities.
 *
 * Weekly score = mean of the daily scores. A mean answers "how good is this
 * week for X overall". The best single day is returned too, because someone
 * planning one ski day cares about the peak, not the average. Activities that
 * aren't possible at all (surfing inland, skiing with no snow) always rank last.
 */
export function rankActivities(days: DailyWeather[]): ActivityRanking[] {
  const scoredDays = days.map((day) => ({ day, scores: scoreDay(day) }));

  const rankings = ACTIVITIES.map((activity) => {
    const daily: DayScore[] = scoredDays.map(({ day, scores }) => ({
      date: day.date,
      ...scores[activity],
      rating: rating(scores[activity].score),
    }));
    const available = daily.some((d) => d.available);
    const score = daily.length ? Math.round(daily.reduce((s, d) => s + d.score, 0) / daily.length) : 0;
    const best = available ? bestOf(daily) : null;
    return {
      activity,
      score,
      rating: rating(score),
      available,
      bestDay: best && best.score > 0 ? best.date : null,
      summary: summarise(activity, daily, best),
      days: daily,
    };
  });

  rankings.sort((a, b) => Number(b.available) - Number(a.available) || b.score - a.score);
  return rankings.map((r, i) => ({ rank: i + 1, ...r }));
}

/** Highest-scoring day; the earliest wins a tie. */
function bestOf(daily: DayScore[]): DayScore | null {
  let best: DayScore | null = null;
  for (const d of daily) if (!best || d.score > best.score) best = d;
  return best;
}

const LABEL: Record<Activity, string> = {
  SKIING: 'Skiing',
  SURFING: 'Surfing',
  OUTDOOR_SIGHTSEEING: 'Outdoor sightseeing',
  INDOOR_SIGHTSEEING: 'Indoor sightseeing',
};

function summarise(activity: Activity, daily: DayScore[], best: DayScore | null): string {
  if (!best) return `${LABEL[activity]} isn't possible here this week: ${daily[0]?.reasons[0] ?? 'no data'}.`;
  if (best.score === 0) return `${LABEL[activity]}: conditions are unsuitable on every day this week.`;
  const good = daily.filter((d) => d.score >= 50).length;
  return `${LABEL[activity]}: ${good} of ${daily.length} days rated good or better; best day ${best.date} (${best.score}/100).`;
}
