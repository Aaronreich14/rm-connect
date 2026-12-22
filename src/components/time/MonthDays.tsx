import { Badge } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { cn } from "@/components/ui/cn";
import { requestCorrection } from "@/app/actions/time";
import type { DaySummary, TimeEvent } from "@/lib/time-data";
import { formatMinutes, STAMP_KINDS, WARNINGS } from "@/lib/time";

const dayFormat = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const timeFormat = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const berlinDate = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

/**
 * Monatsliste: je Tag Ist, Pause, Soll, Abweichung und Hinweise nach ArbZG.
 * Mit canRequest lassen sich zu jeder Stempelung Korrekturen beantragen.
 */
export function MonthDays({
  days,
  events,
  employeeId,
  canRequest,
  backPath,
  today,
  marks = {},
}: {
  days: DaySummary[];
  events: TimeEvent[];
  employeeId: string;
  canRequest: boolean;
  backPath: string;
  /** Heutiges Datum (Berlin): künftige Tage zeigen nur das Soll, keine Abweichung. */
  today: string;
  /** Feiertage und Abwesenheiten je Tag, z. B. "Urlaub" oder "1. Weihnachtsfeiertag" */
  marks?: Record<string, string>;
}) {
  const byDay = new Map<string, TimeEvent[]>();
  for (const e of events) {
    const d = berlinDate(e.occurred_at);
    byDay.set(d, [...(byDay.get(d) ?? []), e]);
  }
  const visible = days.filter((d) => d.worked_minutes > 0 || d.target_minutes > 0 || d.warnings.length > 0 || byDay.has(d.day) || !!marks[d.day]);

  if (visible.length === 0) return <p className="p-5 text-sm text-muted">In diesem Monat gibt es keine Zeiten und kein Soll.</p>;

  return (
    <ul className="divide-y divide-border">
      {visible.map((d) => {
        const future = d.day > today;
        const diff = d.worked_minutes - d.target_minutes;
        const dayEvents = byDay.get(d.day) ?? [];
        return (
          <li key={d.day}>
            <details className="group">
              <summary className={cn("flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-raised", future && "opacity-60")} aria-label={`Tag ${d.day}`}>
                <span className="w-20 text-sm font-medium tabular text-text">{dayFormat.format(new Date(`${d.day}T00:00:00Z`))}</span>
                <span className="w-28 text-sm tabular text-muted">
                  {d.first_in ? timeFormat.format(new Date(d.first_in)) : "–"}–{d.last_out ? timeFormat.format(new Date(d.last_out)) : d.open ? "…" : "–"}
                </span>
                <span className="text-sm tabular" title="Ist">Ist {formatMinutes(d.worked_minutes)}</span>
                <span className="hidden text-sm tabular text-muted sm:inline" title="Pause">Pause {formatMinutes(d.break_minutes)}</span>
                <span className="hidden text-sm tabular text-muted sm:inline" title="Soll">Soll {formatMinutes(d.target_minutes)}</span>
                {future ? (
                  <span className="text-sm text-muted">geplant</span>
                ) : (
                  <span className={cn("text-sm tabular", diff < 0 ? "text-danger" : diff > 0 ? "text-success" : "text-muted")}>{formatMinutes(diff, true)}</span>
                )}
                <span className="flex flex-wrap gap-1">
                  {marks[d.day] ? <Badge tone="info">{marks[d.day]}</Badge> : null}
                  {[...new Set(d.warnings.map((w) => WARNINGS[w].label))].map((label) => (
                    <Badge key={label} tone="warning">{label}</Badge>
                  ))}
                </span>
              </summary>
              <div className="flex flex-col gap-2 bg-raised/50 px-5 pb-4 pt-2">
                {d.warnings.map((w) => (
                  <p key={w} className="text-xs text-warning">{WARNINGS[w].text}</p>
                ))}
                {dayEvents.length === 0 ? <p className="text-sm text-muted">Keine Stempelungen.</p> : null}
                <ul className="flex flex-col gap-2">
                  {dayEvents.map((e) => (
                    <li key={e.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className={cn("w-28", e.cancelled_at && "text-muted line-through")}>{STAMP_KINDS[e.kind]}</span>
                      <span className={cn("tabular", e.cancelled_at && "text-muted line-through")}>{timeFormat.format(new Date(e.occurred_at))}</span>
                      {e.source === "correction" ? <Badge tone="info">Korrektur</Badge> : null}
                      {e.source === "offline" ? <Badge tone="neutral">offline</Badge> : null}
                      {e.latitude !== null ? <Badge>mit Standort</Badge> : null}
                      {e.cancelled_at ? <Badge>storniert</Badge> : null}
                      {canRequest && !e.cancelled_at ? (
                        <details className="basis-full sm:ml-auto sm:basis-auto">
                          <summary className="cursor-pointer text-xs text-primary">Korrigieren</summary>
                          <form action={requestCorrection} className="mt-2 flex flex-wrap items-end gap-2">
                            <input type="hidden" name="employeeId" value={employeeId} />
                            <input type="hidden" name="eventId" value={e.id} />
                            <input type="hidden" name="date" value={berlinDate(e.occurred_at)} />
                            <input type="hidden" name="zurueck" value={backPath} />
                            <Input name="time" type="time" aria-label="Neue Uhrzeit" className="h-8 w-28" defaultValue={timeFormat.format(new Date(e.occurred_at))} />
                            <Input name="reason" required minLength={3} maxLength={500} placeholder="Grund" aria-label="Grund" className="h-8 w-48" />
                            <SubmitButton size="sm" variant="secondary" name="action" value="change">Uhrzeit ändern</SubmitButton>
                            <SubmitButton size="sm" variant="ghost" name="action" value="cancel">Stornieren</SubmitButton>
                          </form>
                        </details>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
