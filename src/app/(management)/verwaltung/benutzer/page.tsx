import type { Metadata } from "next";
import { Suspense } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { getCurrentUser } from "@/lib/auth";
import { flashFrom } from "@/lib/flash";
import { can, canAnywhere } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getVisibleUnits } from "@/lib/units";
import { assignRole, inviteUser, revokeRole, setAccountStatus } from "./actions";

export const metadata: Metadata = { title: "Benutzer" };

type Account = {
  id: string;
  kind: string;
  status: "invited" | "active" | "locked" | "deactivated";
  mfa_required: boolean;
  last_sign_in_at: string | null;
  version: number;
  person: { first_name: string; last_name: string; business_email: string | null } | null;
};
type Assignment = { id: string; user_id: string; role_id: string; business_unit_id: string | null };
type Role = { id: string; key: string; name: string; kind: string; privileged: boolean };

const STATUS: Record<Account["status"], { label: string; tone: Tone }> = {
  invited: { label: "Eingeladen", tone: "info" },
  active: { label: "Aktiv", tone: "success" },
  locked: { label: "Gesperrt", tone: "warning" },
  deactivated: { label: "Deaktiviert", tone: "neutral" },
};

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

async function UserAdmin() {
  const [user, units] = await Promise.all([getCurrentUser(), getVisibleUnits()]);
  const supabase = await createClient();
  const [{ data: accounts }, { data: assignments }, { data: roles }] = await Promise.all([
    supabase
      .schema("core")
      .from("user_account")
      .select("id, kind, status, mfa_required, last_sign_in_at, version, person:person_id(first_name, last_name, business_email)")
      .order("created_at", { ascending: false })
      .limit(500),
    supabase.schema("iam").from("role_assignment").select("id, user_id, role_id, business_unit_id").is("revoked_at", null),
    supabase.schema("iam").from("role").select("id, key, name, kind, privileged").is("archived_at", null).order("sort_order"),
  ]);

  const roleById = new Map(((roles as Role[] | null) ?? []).map((r) => [r.id, r]));
  const unitById = new Map(units.map((u) => [u.id, u]));
  const byUser = new Map<string, Assignment[]>();
  for (const a of (assignments as Assignment[] | null) ?? []) {
    byUser.set(a.user_id, [...(byUser.get(a.user_id) ?? []), a]);
  }

  const canManageGlobal = can(user.permissions, "iam", "manage", null, "all");
  const inviteUnits = units.filter((u) => can(user.permissions, "iam", "create", u.id));
  const assignableRoles = ((roles as Role[] | null) ?? []).filter(
    (r) => r.kind === "internal" && (!r.privileged || canAnywhere(user.permissions, "iam", "manage", "unit")),
  );
  const list = ((accounts as Account[] | null) ?? []).filter((a) => a.kind === "internal");

  return (
    <>
      {inviteUnits.length > 0 ? (
        <Card className="mb-6">
          <CardHeader
            title="Mitarbeiter einladen"
            description="Die Person erhält eine E-Mail und legt ihr Passwort selbst fest. Eine Selbstregistrierung gibt es nicht."
          />
          <form action={inviteUser} className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
            <Field label="Vorname" htmlFor="firstName">
              <Input id="firstName" name="firstName" required maxLength={100} />
            </Field>
            <Field label="Nachname" htmlFor="lastName">
              <Input id="lastName" name="lastName" required maxLength={100} />
            </Field>
            <Field label="Geschäftliche E-Mail" htmlFor="email">
              <Input id="email" name="email" type="email" required />
            </Field>
            <Field label="Bereich" htmlFor="unitId">
              <Select id="unitId" name="unitId" required>
                {inviteUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Rolle" htmlFor="roleId">
              <Select id="roleId" name="roleId" required defaultValue={assignableRoles.find((r) => r.key === "mitarbeiter")?.id}>
                {assignableRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                    {r.privileged ? " (MFA)" : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="sm:col-span-2 lg:col-span-5">
              <SubmitButton pendingText="Einladung wird versendet …">Einladung senden</SubmitButton>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={`Benutzerkonten (${list.length})`} description="Angezeigt werden nur Konten aus Bereichen, für die du berechtigt bist." />
        {list.length === 0 ? (
          <EmptyState title="Keine Benutzerkonten sichtbar" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Status</Th>
                <Th>Rollen</Th>
                <Th className="hidden xl:table-cell">Letzte Anmeldung</Th>
                <Th className="text-right">Aktionen</Th>
              </tr>
            </thead>
            <tbody>
              {list.map((a) => {
                const own = a.id === user.id;
                const rows = byUser.get(a.id) ?? [];
                return (
                  <tr key={a.id}>
                    <Td>
                      <div className="font-medium">
                        {a.person ? `${a.person.first_name} ${a.person.last_name}` : "–"}
                        {own ? <span className="ml-2 text-xs text-muted">(du)</span> : null}
                      </div>
                      <div className="text-xs text-muted">{a.person?.business_email}</div>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Badge>
                        {a.mfa_required ? <Badge tone="primary">MFA-Pflicht</Badge> : null}
                      </div>
                    </Td>
                    <Td>
                      <ul className="flex flex-col gap-1">
                        {rows.map((r) => (
                          <li key={r.id} className="flex items-center gap-2 text-sm">
                            <span>
                              {roleById.get(r.role_id)?.name ?? "Unbekannte Rolle"}
                              <span className="text-muted"> · {r.business_unit_id ? (unitById.get(r.business_unit_id)?.code ?? "–") : "alle Bereiche"}</span>
                            </span>
                            {!own ? (
                              <form action={revokeRole}>
                                <input type="hidden" name="assignmentId" value={r.id} />
                                <button type="submit" className="text-xs text-danger hover:underline" aria-label={`Rolle ${roleById.get(r.role_id)?.name} entziehen`}>
                                  entziehen
                                </button>
                              </form>
                            ) : null}
                          </li>
                        ))}
                        {rows.length === 0 ? <li className="text-xs text-muted">keine Rolle</li> : null}
                      </ul>
                      {!own ? (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-xs text-primary">Rolle hinzufügen</summary>
                          <form action={assignRole} className="mt-2 flex flex-wrap items-center gap-2">
                            <input type="hidden" name="userId" value={a.id} />
                            <Select name="roleId" aria-label="Rolle" className="h-8 w-auto">
                              {assignableRoles.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                            </Select>
                            <Select name="unitId" aria-label="Bereich" className="h-8 w-auto">
                              {canManageGlobal ? <option value="all">Alle Bereiche</option> : null}
                              {units.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.code}
                                </option>
                              ))}
                            </Select>
                            <SubmitButton size="sm" variant="secondary">
                              Zuordnen
                            </SubmitButton>
                          </form>
                        </details>
                      ) : null}
                    </Td>
                    <Td className="hidden tabular text-muted xl:table-cell">
                      {a.last_sign_in_at ? dateFormat.format(new Date(a.last_sign_in_at)) : "noch nie"}
                    </Td>
                    <Td className="text-right">
                      {!own ? (
                        <form action={setAccountStatus}>
                          <input type="hidden" name="userId" value={a.id} />
                          <input type="hidden" name="version" value={a.version} />
                          <input type="hidden" name="status" value={a.status === "deactivated" ? "active" : "deactivated"} />
                          <SubmitButton size="sm" variant={a.status === "deactivated" ? "secondary" : "ghost"}>
                            {a.status === "deactivated" ? "Reaktivieren" : "Deaktivieren"}
                          </SubmitButton>
                        </form>
                      ) : null}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}

async function Flash({ searchParams }: { searchParams: PageProps<"/verwaltung/benutzer">["searchParams"] }) {
  const { ok, fehler } = await flashFrom(searchParams);
  if (ok) return <div className="mb-4"><Alert tone="success">{ok}</Alert></div>;
  if (fehler) return <div className="mb-4"><Alert tone="danger">{fehler}</Alert></div>;
  return null;
}

export default function UsersPage({ searchParams }: PageProps<"/verwaltung/benutzer">) {
  return (
    <>
      <PageHeader title="Benutzer" description="Konten anlegen, Rollen zuordnen, Zugänge deaktivieren" />
      <Suspense fallback={null}>
        <Flash searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <UserAdmin />
      </Suspense>
    </>
  );
}
