import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import * as s from "../schema";

type Db = DrizzleD1Database<typeof s>;

/** An event that may be owed its morning-after email, and the band it goes to. */
export type WrapUpCandidate = {
  event: typeof s.events.$inferSelect;
  band: typeof s.bands.$inferSelect;
};

/**
 * Published events that started inside `window` and have not had their
 * morning-after email, for bands in good standing. A draft never ran, and a
 * banned band is not written to.
 *
 * Start times carry their own UTC offset, so they are compared through
 * `julianday` rather than as text.
 */
export function wrapUpCandidates(
  db: Db,
  window: { from: string; to: string },
  limit: number,
): Promise<WrapUpCandidate[]> {
  return db
    .select({ event: s.events, band: s.bands })
    .from(s.events)
    .innerJoin(s.bands, eq(s.events.bandId, s.bands.id))
    .where(
      and(
        isNull(s.events.wrapUpEmailSentAt),
        ne(s.events.status, "draft"),
        isNull(s.bands.bannedAt),
        sql`julianday(${s.events.startsAt}) between julianday(${window.from}) and julianday(${window.to})`,
      ),
    )
    .orderBy(s.events.startsAt)
    .limit(limit);
}

/**
 * Marks the event's email as sent at `at`, unless a run got there first.
 * True only for the run that claimed it, so two overlapping runs cannot both
 * send.
 */
export async function claimWrapUp(db: Db, eventId: string, at: string): Promise<boolean> {
  const claimed = await db
    .update(s.events)
    .set({ wrapUpEmailSentAt: at })
    .where(and(eq(s.events.id, eventId), isNull(s.events.wrapUpEmailSentAt)))
    .returning({ id: s.events.id });
  return claimed.length > 0;
}

/** Gives back this run's claim after the send failed, so the next run tries again. */
export async function releaseWrapUp(db: Db, eventId: string, at: string): Promise<void> {
  await db
    .update(s.events)
    .set({ wrapUpEmailSentAt: null })
    .where(and(eq(s.events.id, eventId), eq(s.events.wrapUpEmailSentAt, at)));
}
