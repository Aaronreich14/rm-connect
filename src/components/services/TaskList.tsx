import { Check } from "lucide-react";
import { recordService } from "@/app/actions/services";
import { Badge } from "@/components/ui/Badge";
import { Field, Select, Textarea } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { RECORD_STATUS } from "@/lib/services";
import type { DueTask } from "@/lib/services-data";

const timeFormat = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/** Fällige Leistungen eines Tages mit Erfassung (große Tippflächen für die App). */
export function TaskList({ tasks, day, backPath, canRecord }: { tasks: DueTask[]; day: string; backPath: string; canRecord: boolean }) {
  if (tasks.length === 0) return <p className="px-5 py-4 text-sm text-muted">Für diesen Tag sind keine Leistungen geplant.</p>;
  return (
    <ul className="divide-y divide-border">
      {tasks.map((t) => (
        <li key={t.spec_id} className="flex flex-col gap-2 px-5 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium text-text">{t.name}</p>
              <p className="text-xs text-muted">
                {t.room_name ?? "ganzes Objekt"}
                {t.minutes ? ` · ca. ${t.minutes} Min.` : ""}
              </p>
              {t.description ? <p className="mt-0.5 text-xs text-muted">{t.description}</p> : null}
            </div>
            {t.status ? (
              <Badge tone={RECORD_STATUS[t.status].tone}>
                {RECORD_STATUS[t.status].label}
                {t.recorded_at ? ` ${timeFormat.format(new Date(t.recorded_at))}` : ""}
              </Badge>
            ) : null}
          </div>
          {t.note ? <p className="text-xs text-text">Hinweis: {t.note}</p> : null}
          {canRecord ? (
            <div className="flex flex-wrap items-start gap-2">
              {t.status !== "done" ? (
                <form action={recordService}>
                  <input type="hidden" name="specId" value={t.spec_id} />
                  <input type="hidden" name="day" value={day} />
                  <input type="hidden" name="status" value="done" />
                  <input type="hidden" name="zurueck" value={backPath} />
                  <SubmitButton size="sm">
                    <Check className="size-4" aria-hidden /> Erledigt<span className="sr-only">: {t.name}{t.room_name ? ` (${t.room_name})` : ""}</span>
                  </SubmitButton>
                </form>
              ) : null}
              <details className="flex-1">
                <summary className="cursor-pointer py-1.5 text-sm text-primary">Problem melden<span className="sr-only">: {t.name}</span></summary>
                <form action={recordService} className="mt-2 flex flex-col gap-2">
                  <input type="hidden" name="specId" value={t.spec_id} />
                  <input type="hidden" name="day" value={day} />
                  <input type="hidden" name="zurueck" value={backPath} />
                  <Field label="Stand" htmlFor={`st-${t.spec_id}`}>
                    <Select id={`st-${t.spec_id}`} name="status" defaultValue="partial">
                      <option value="partial">{RECORD_STATUS.partial.label}</option>
                      <option value="not_possible">{RECORD_STATUS.not_possible.label}</option>
                    </Select>
                  </Field>
                  <Field label="Begründung" htmlFor={`note-${t.spec_id}`}>
                    <Textarea id={`note-${t.spec_id}`} name="note" required maxLength={500} placeholder="z. B. Raum verschlossen" />
                  </Field>
                  <SubmitButton size="sm" variant="secondary" className="self-start">Speichern</SubmitButton>
                </form>
              </details>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
