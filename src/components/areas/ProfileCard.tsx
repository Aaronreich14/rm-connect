import { signOut } from "@/app/actions/session";
import { setLocale } from "@/app/(management)/profil/actions";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Select } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import type { CurrentUser } from "@/lib/auth";

export const LANGUAGES: Record<string, string> = {
  de: "Deutsch", en: "English", ro: "Română", pl: "Polski", tr: "Türkçe", uk: "Українська", ru: "Русский", it: "Italiano",
};

/** Kompaktes Profil für Mitarbeiter-App und Kundenportal. */
export function ProfileCard({ user, backPath }: { user: CurrentUser; backPath: string }) {
  return (
    <Card>
      <CardHeader title={user.displayName} description={user.kind === "customer" ? "Kundenzugang" : "Mitarbeiterkonto"} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 p-5 text-sm">
        <dt className="text-muted">Zwei-Faktor</dt>
        <dd>{user.aal === "aal2" ? <Badge tone="success">Aktiv</Badge> : <Badge tone="neutral">Nicht verwendet</Badge>}</dd>
      </dl>
      <form action={setLocale} className="flex flex-col gap-3 border-t border-border p-5">
        <input type="hidden" name="zurueck" value={backPath} />
        <Field label="Bevorzugte Sprache" htmlFor="locale" hint="Weitere Sprachen der Oberfläche folgen in Phase 7.">
          <Select id="locale" name="locale" defaultValue={user.locale} className="h-12">
            {Object.entries(LANGUAGES).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </Field>
        <SubmitButton variant="secondary" size="lg">Sprache speichern</SubmitButton>
      </form>
      <div className="flex flex-col gap-3 border-t border-border p-5">
        <form action={signOut}>
          <SubmitButton variant="secondary" size="lg" className="w-full">Abmelden</SubmitButton>
        </form>
        <form action={signOut}>
          <input type="hidden" name="scope" value="global" />
          <SubmitButton variant="danger" size="lg" className="w-full">Auf allen Geräten abmelden</SubmitButton>
        </form>
      </div>
    </Card>
  );
}
