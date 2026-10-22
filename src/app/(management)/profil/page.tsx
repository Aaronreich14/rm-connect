import type { Metadata } from "next";
import { Suspense } from "react";
import { signOut } from "@/app/actions/session";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Table, Td, Th } from "@/components/ui/Table";
import { getCurrentUser } from "@/lib/auth";
import { flashFrom } from "@/lib/flash";
import { createClient } from "@/lib/supabase/server";
import { setLocale } from "./actions";

export const metadata: Metadata = { title: "Profil" };

const LANGUAGES: Record<string, string> = {
  de: "Deutsch", en: "English", ro: "Română", pl: "Polski", tr: "Türkçe", uk: "Українська", ru: "Русский", it: "Italiano",
};
const EVENTS: Record<string, string> = {
  sign_in: "Anmeldung", sign_out: "Abmeldung", mfa_enrolled: "Zweiter Faktor eingerichtet", mfa_verified: "Zweiter Faktor bestätigt",
  mfa_failed: "Falscher MFA-Code", password_changed: "Passwort geändert",
};
const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

async function Profile({ searchParams }: { searchParams: PageProps<"/profil">["searchParams"] }) {
  const user = await getCurrentUser();
  const { ok, fehler } = await flashFrom(searchParams);
  const supabase = await createClient();
  const { data: events } = await supabase
    .schema("audit")
    .from("security_event")
    .select("id, occurred_at, event, ip_address, user_agent")
    .eq("user_id", user.id)
    .order("occurred_at", { ascending: false })
    .limit(20);

  return (
    <div className="flex flex-col gap-6">
      {ok ? <Alert tone="success">{ok}</Alert> : null}
      {fehler ? <Alert tone="danger">{fehler}</Alert> : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={user.displayName} description="Dein Konto bei R&M CONNECT" />
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 p-5 text-sm">
            <dt className="text-muted">Status</dt>
            <dd><Badge tone="success">Aktiv</Badge></dd>
            <dt className="text-muted">Zwei-Faktor</dt>
            <dd>
              {user.aal === "aal2" ? <Badge tone="success">Mit zweitem Faktor angemeldet</Badge> : <Badge tone="neutral">Nicht verwendet</Badge>}
              {user.mfaRequired ? <span className="ml-2 text-xs text-muted">für deine Rolle Pflicht</span> : null}
            </dd>
          </dl>
          <form action={setLocale} className="flex items-end gap-3 border-t border-border p-5">
            <div className="flex-1">
              <Field label="Bevorzugte Sprache" htmlFor="locale" hint="Die Oberfläche ist derzeit nur auf Deutsch verfügbar; weitere Sprachen folgen in Phase 7.">
                <Select id="locale" name="locale" defaultValue={user.locale}>
                  {Object.entries(LANGUAGES).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <SubmitButton variant="secondary">Speichern</SubmitButton>
          </form>
        </Card>
        <Card>
          <CardHeader title="Sitzungen" description="Wenn du ein Gerät verloren hast oder etwas verdächtig wirkt" />
          <div className="p-5">
            <form action={signOut}>
              <input type="hidden" name="scope" value="global" />
              <SubmitButton variant="danger">Auf allen Geräten abmelden</SubmitButton>
            </form>
          </div>
        </Card>
      </div>
      <Card>
        <CardHeader title="Letzte Sicherheitsereignisse" />
        <Table>
          <thead>
            <tr><Th>Zeitpunkt</Th><Th>Ereignis</Th><Th className="hidden md:table-cell">Gerät</Th></tr>
          </thead>
          <tbody>
            {((events as { id: number; occurred_at: string; event: string; user_agent: string | null }[] | null) ?? []).map((e) => (
              <tr key={e.id}>
                <Td className="tabular whitespace-nowrap">{dateFormat.format(new Date(e.occurred_at))}</Td>
                <Td>{EVENTS[e.event] ?? e.event}</Td>
                <Td className="hidden max-w-md truncate text-xs text-muted md:table-cell">{e.user_agent ?? "–"}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

export default function ProfilePage({ searchParams }: PageProps<"/profil">) {
  return (
    <>
      <PageHeader title="Profil" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Profile searchParams={searchParams} />
      </Suspense>
    </>
  );
}
