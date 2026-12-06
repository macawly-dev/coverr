import { HN_OFFSET } from "./core";

/**
 * When a band hears how its night went: the morning-after email, with the
 * paid tickets and a button to the closing report.
 *
 * Sent at 10:00 in Honduras the morning after, by the hourly job, so it lands
 * once the band is awake and the door phones have had the night to sync.
 */

const HOUR_MS = 60 * 60 * 1000;

/** "10:00" in Honduras, the hour the email is due. */
export const WRAP_UP_LOCAL_TIME = "10:00";

/**
 * The email is never due sooner than this after the start. A show that starts
 * at 12:30am is the night before's show, and its morning is that same day; a
 * matinee at 8am has had no night yet, so its morning is the next one.
 */
const MIN_HOURS_AFTER_START = 6;

/**
 * Past this the moment has gone. Without it, the first run after this job was
 * deployed would congratulate every band on every show it ever played, and a
 * run missed for a day would send yesterday's congratulations late.
 */
const SEND_WINDOW_HOURS = 24;

/** A day in Honduras, YYYY-MM-DD, for a moment given as UTC milliseconds. */
function hondurasDay(utcMs: number): string {
  const offsetMs = Number(HN_OFFSET.slice(0, 3)) * HOUR_MS;
  return new Date(utcMs + offsetMs).toISOString().slice(0, 10);
}

/**
 * The moment the morning-after email for an event starting at `startsAt` is
 * due: the first 10:00 in Honduras at least six hours after the start. Null
 * when the start time cannot be read, so a bad date sends nothing rather than
 * something at the wrong time.
 */
export function wrapUpDueAt(startsAt: string): Date | null {
  const start = Date.parse(startsAt);
  if (Number.isNaN(start)) return null;
  const earliest = start + MIN_HOURS_AFTER_START * HOUR_MS;
  const sameDay = Date.parse(`${hondurasDay(earliest)}T${WRAP_UP_LOCAL_TIME}:00${HN_OFFSET}`);
  return new Date(sameDay >= earliest ? sameDay : sameDay + 24 * HOUR_MS);
}

/** Whether the email for this event should go out on a run at `now`. */
export function wrapUpIsDue(startsAt: string, now: Date): boolean {
  const dueAt = wrapUpDueAt(startsAt);
  if (!dueAt) return false;
  const late = now.getTime() - dueAt.getTime();
  return late >= 0 && late < SEND_WINDOW_HOURS * HOUR_MS;
}

/**
 * The window of start times a run at `now` could owe an email for, wide
 * enough to hold every one `wrapUpIsDue` accepts: its due time is at most
 * 6 + 24 hours after the start, and it stays due for 24 more. For narrowing a
 * query; `wrapUpIsDue` makes the decision.
 */
export function wrapUpStartWindow(now: Date): { from: string; to: string } {
  const longest = MIN_HOURS_AFTER_START + 24 + SEND_WINDOW_HOURS;
  return {
    from: new Date(now.getTime() - longest * HOUR_MS).toISOString(),
    to: new Date(now.getTime() - MIN_HOURS_AFTER_START * HOUR_MS).toISOString(),
  };
}
