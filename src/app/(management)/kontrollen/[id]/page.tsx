import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { saveInspection } from "@/app/actions/quality";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { getSite } from "@/lib/crm-data";
import { flashFrom } from "@/lib/flash";
import { germanDate } from "@/lib/hygiene";
import { SCORES, scorePct, scoreTone } from "@/lib/quality";
import { getInspection, qmRights } from "@/lib/quality-data";

export const metadata: Metadata = { title: "Qualitätskontrolle" };

async function Inspection({ params, searchParams }: PageProps<"/kontrollen/[id]">) {
  const { id } = await params;
  const [data, flash] = await Promise.all([getInspection(id), flashFrom(searchParams)]);
  if (!data) notFound();
  const { inspection: i, results } = data;
  const [site, rights] = await Promise.all([getSite(i.site_id), qmRights(i.site_id)]);
  const editable = i.status === "draft" && rights.edit;
  const pct = i.status === "completed" ? i.score_pct : scorePct(results);
  const areas = [...new Set(results.map((r) => r.area))];

  return (
    <>
      <Link href={`/objekte/${i.site_id}?tab=qualitaet`} className="mb-2 inline-flex items-center gap-1 text-sm text-muted"><ArrowLeft className="size-4" aria-hidden /> {site?.name ?? "Objekt"}</Link>
      <PageHeader
        title={i.title}
        description={`${site?.name ?? ""} · ${germanDate(i.inspected_on)}`}
        actions={<Badge tone={i.status === "draft" ? "warning" : scoreTone(pct)}>{i.status === "draft" ? "Entwurf" : "Abgeschlossen"}{pct !== null ? ` · ${String(pct).replace(".", ",")} %` : ""}</Badge>}
      />
      <div className="flex flex-col gap-4">
        {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
        {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
        <form action={saveInspection} className="flex flex-col gap-4">
          <input type="hidden" name="inspectionId" value={i.id} />
          {areas.map((area) => (
            <Card key={area}>
              <CardHeader title={area} />
              <ul className="divide-y divide-border">
                {results.filter((r) => r.area === area).map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 px-5 py-3 text-sm md:flex-row md:items-center">
                    <span className="flex-1 text-text">{r.criterion}{r.weight > 1 ? <span className="ml-1 text-xs text-muted">(Gewicht {r.weight})</span> : null}</span>
                    {editable ? (
                      <>
                        <fieldset className="flex gap-1" aria-label={`Bewertung: ${r.criterion}`}>
                          {([2, 1, 0] as const).map((s) => (
                            <label key={s} className="flex cursor-pointer items-center gap-1 rounded-lg border border-border px-2 py-1.5 has-[:checked]:border-primary has-[:checked]:bg-primary/10">
                              <input type="radio" name={`score-${r.id}`} value={s} defaultChecked={r.score === s} className="accent-[var(--primary)]" /> {SCORES[s].label}
                            </label>
                          ))}
                          <label className="flex cursor-pointer items-center gap-1 rounded-lg border border-border px-2 py-1.5 text-muted has-[:checked]:border-primary">
                            <input type="radio" name={`score-${r.id}`} value="" defaultChecked={r.score === null} className="accent-[var(--primary)]" /> n. b.
                          </label>
                        </fieldset>
                        <Input name={`note-${r.id}`} defaultValue={r.note ?? ""} maxLength={500} placeholder="Bemerkung" aria-label={`Bemerkung: ${r.criterion}`} className="md:max-w-56" />
                      </>
                    ) : (
                      <span className="flex items-center gap-2">
                        {r.note ? <span className="text-xs text-muted">{r.note}</span> : null}
                        {r.score === null ? <Badge>nicht bewertet</Badge> : <Badge tone={SCORES[r.score as 0 | 1 | 2].tone}>{SCORES[r.score as 0 | 1 | 2].label}</Badge>}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
          {editable ? (
            <Card>
              <div className="flex flex-col gap-3 p-5">
                <Field label="Gesamtbemerkung" htmlFor="ins-note"><Textarea id="ins-note" name="note" rows={2} maxLength={2000} defaultValue={i.note ?? ""} /></Field>
                <p className="text-sm text-muted">Beim Abschließen wird jeder als „mangelhaft“ bewertete Punkt zu einem Mangel mit Frist von 7 Tagen.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className={buttonClass("secondary")}>Zwischenspeichern</button>
                  <button type="submit" name="abschliessen" value="1" className={buttonClass("primary")}>Kontrolle abschließen</button>
                </div>
              </div>
            </Card>
          ) : i.note ? <Alert tone="info">{i.note}</Alert> : null}
        </form>
      </div>
    </>
  );
}

export default function InspectionPage(props: PageProps<"/kontrollen/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <Inspection {...props} />
    </Suspense>
  );
}
