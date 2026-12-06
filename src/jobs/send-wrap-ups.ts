import { drizzle } from "drizzle-orm/d1";
import { channelTotals } from "../db/queries/event-totals";
import { readFlags } from "../db/queries/flags";
import { priceToUnlock, unlockForEvent } from "../db/queries/unlocks";
import {
  claimWrapUp,
  releaseWrapUp,
  type WrapUpCandidate,
  wrapUpCandidates,
} from "../db/queries/wrap-ups";
import * as s from "../db/schema";
import { makeTransport } from "../lib/email";
import { wrapUpIsDue, wrapUpStartWindow } from "../lib/wrap-up";
import { wrapUpEmailHtml, wrapUpEmailSubject, wrapUpEmailText } from "../views/email";

type Env = {
  DB: D1Database;
  PROOFS?: R2Bucket;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  APP_ORIGIN: string;
};

type Db = ReturnType<typeof drizzle<typeof s>>;

/**
 * Events considered per run. A night with more shows than this is far beyond
 * today's bands; the rest are still due on the next run, an hour later, and
 * it keeps one run well inside D1's per-invocation query limit.
 */
const BATCH = 25;

/**
 * Emails each band the morning after a show: the tickets that were paid for,
 * and a button to the closing report (lib/wrap-up.ts decides when).
 *
 * Runs from the hourly trigger. Each event is claimed before its email goes
 * out and released if the send fails, so it is sent once and a failure — the
 * free plan's daily quota, say — is retried on the next run while the window
 * lasts. A night with no paid tickets is skipped: there is nothing to
 * congratulate, and it was probably not run through Coverr.
 */
export async function sendWrapUps(env: Env, now = new Date()): Promise<{ sent: number }> {
  const db = drizzle(env.DB, { schema: s });
  const due = (await wrapUpCandidates(db, wrapUpStartWindow(now), BATCH)).filter(({ event }) =>
    wrapUpIsDue(event.startsAt, now),
  );
  if (due.length === 0) return { sent: 0 };

  const { billing } = await readFlags(db);
  let sent = 0;
  for (const candidate of due) {
    if (await sendWrapUp(env, db, candidate, { billing, now })) sent += 1;
  }
  console.log(`[wrap-ups] due=${due.length} sent=${sent}`);
  return { sent };
}

async function sendWrapUp(
  env: Env,
  db: Db,
  { event, band }: WrapUpCandidate,
  run: { billing: boolean; now: Date },
): Promise<boolean> {
  const { counts } = await channelTotals(db, event.id);
  const paidTickets = counts.sold - counts.comp;
  if (paidTickets === 0) return false;
  const reportPrice = run.billing ? await chargedPrice(db, { event, band }, paidTickets) : null;

  const claimedAt = run.now.toISOString();
  if (!(await claimWrapUp(db, event.id, claimedAt))) return false;

  const mail = { event, paidTickets, reportPrice, origin: env.APP_ORIGIN };
  const result = await makeTransport(env).send({
    to: band.contactEmail,
    subject: wrapUpEmailSubject(mail),
    html: wrapUpEmailHtml(mail),
    text: wrapUpEmailText(mail),
  });
  if (!result.ok) {
    await releaseWrapUp(db, event.id, claimedAt);
    console.error(`[wrap-ups] failed for ${event.slug}, retrying next run: ${result.error}`);
    return false;
  }
  return true;
}

/**
 * What opening this event's closing report would charge, the figure the money
 * page shows. Null once it is unlocked or when nothing would be charged.
 */
async function chargedPrice(
  db: Db,
  { event, band }: WrapUpCandidate,
  paidTickets: number,
): Promise<number | null> {
  if (await unlockForEvent(db, event.id)) return null;
  const price = await priceToUnlock(db, { band, event, paidTickets });
  return price.amount > 0 ? price.amount : null;
}
