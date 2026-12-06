import { describe, expect, it } from "vitest";
import { wrapUpDueAt, wrapUpIsDue, wrapUpStartWindow } from "../src/lib/wrap-up";
import { wrapUpEmailHtml, wrapUpEmailSubject, wrapUpEmailText } from "../src/views/email";

/**
 * The morning-after email: a band hears how many paid, at 10:00 the morning
 * after its show, once, and is pointed at the closing report.
 */

/** A moment in Honduras, the way the event form stores a start. */
const hn = (dateTime: string) => `${dateTime}:00-06:00`;
const at = (dateTime: string) => new Date(hn(dateTime));

describe("when the email is due", () => {
  it("is 10am the morning after a night show", () => {
    expect(wrapUpDueAt(hn("2026-12-05T21:00"))).toEqual(at("2026-12-06T10:00"));
  });

  it("is that same morning for a show that starts after midnight", () => {
    expect(wrapUpDueAt(hn("2026-12-06T00:30"))).toEqual(at("2026-12-06T10:00"));
  });

  it("waits for the next morning after a matinee or a morning show", () => {
    expect(wrapUpDueAt(hn("2026-12-05T14:00"))).toEqual(at("2026-12-06T10:00"));
    expect(wrapUpDueAt(hn("2026-12-05T08:00"))).toEqual(at("2026-12-06T10:00"));
  });

  it("crosses a month and a year end", () => {
    expect(wrapUpDueAt(hn("2026-12-31T22:00"))).toEqual(at("2027-01-01T10:00"));
  });

  it("goes out on the first run from 10am, and not a day late", () => {
    const show = hn("2026-12-05T21:00");
    expect(wrapUpIsDue(show, at("2026-12-06T09:59"))).toBe(false);
    expect(wrapUpIsDue(show, at("2026-12-06T10:00"))).toBe(true);
    expect(wrapUpIsDue(show, at("2026-12-06T10:17"))).toBe(true);
    expect(wrapUpIsDue(show, at("2026-12-07T09:59"))).toBe(true);
    expect(wrapUpIsDue(show, at("2026-12-07T10:00"))).toBe(false);
    expect(wrapUpIsDue(show, at("2027-03-01T10:00"))).toBe(false);
  });

  it("never sends for a start time it cannot read", () => {
    expect(wrapUpDueAt("pronto")).toBeNull();
    expect(wrapUpIsDue("pronto", at("2026-12-06T10:00"))).toBe(false);
  });

  // The query narrows by start time before the rule decides, so a start the
  // rule would send for must never fall outside what the query asks for.
  it("asks the database for every start that could be due", () => {
    const now = at("2026-12-06T10:17");
    const { from, to } = wrapUpStartWindow(now);
    for (let hoursBefore = 0; hoursBefore <= 96; hoursBefore += 0.5) {
      const start = new Date(now.getTime() - hoursBefore * 3_600_000).toISOString();
      if (wrapUpIsDue(start, now)) {
        expect(Date.parse(start)).toBeGreaterThanOrEqual(Date.parse(from));
        expect(Date.parse(start)).toBeLessThanOrEqual(Date.parse(to));
      }
    }
  });
});

describe("what the email says", () => {
  const mail = {
    event: { name: "Noche de <Covers>", slug: "noche-de-covers" },
    paidTickets: 187,
    reportPrice: null,
    origin: "https://coverr.live",
  };

  it("congratulates the band and gives the paid tickets", () => {
    expect(wrapUpEmailSubject(mail)).toBe("¡Felicidades por Noche de <Covers>!");
    const text = wrapUpEmailText(mail);
    expect(text).toContain("Boletos pagados en Noche de <Covers>: 187");
    expect(text).toContain("No se cuentan las cortesías ni los boletos reembolsados.");
  });

  it("points at the closing report, in vos", () => {
    expect(wrapUpEmailText(mail)).toContain("https://coverr.live/admin/e/noche-de-covers/dinero");
    const html = wrapUpEmailHtml(mail);
    expect(html).toContain('href="https://coverr.live/admin/e/noche-de-covers/dinero"');
    expect(html).toContain("hacé clic en este botón");
    expect(html).toContain("Ver el cierre");
  });

  it("escapes the event name in the page", () => {
    expect(wrapUpEmailHtml(mail)).toContain("Noche de &lt;Covers&gt;");
    expect(wrapUpEmailHtml(mail)).not.toContain("<Covers>");
  });

  // Attendance is free every time; only the report is ever charged for, and
  // only when there is a price is one mentioned.
  it("names a price only when opening the report would charge one", () => {
    expect(wrapUpEmailText(mail)).not.toContain("cuesta");
    expect(wrapUpEmailHtml(mail)).not.toContain("cuesta");
    const charged = { ...mail, reportPrice: 150_000 };
    expect(wrapUpEmailText(charged)).toContain("El reporte de cierre de esta noche cuesta L1,500.");
    expect(wrapUpEmailHtml(charged)).toContain("El reporte de cierre de esta noche cuesta L1,500.");
  });
});
