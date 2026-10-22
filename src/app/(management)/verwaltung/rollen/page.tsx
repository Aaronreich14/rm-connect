import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Table, Td, Th } from "@/components/ui/Table";
import { cn } from "@/components/ui/cn";
import { getCurrentUser } from "@/lib/auth";
import { flashFrom } from "@/lib/flash";
import { can, levelOf, SCOPE_LABELS, SCOPES, type Action, type Scope } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { setModuleLevel } from "./actions";

export const metadata: Metadata = { title: "Rollen und Rechte" };

type Role = { id: string; key: string; name: string; kind: string; privileged: boolean };
type Module = { key: string; name: string };
type Grant = { role_id: string; module_key: string; action: Action; scope: Scope };

function cell(grants: Grant[]) {
  if (grants.length === 0) return "–";
  const level = levelOf(grants.map((g) => g.action));
  const scope = grants[0].scope;
  return `${level === "individuell" ? "*" : level}·${SCOPE_LABELS[scope].short}`;
}

async function Matrix({ selectedKey }: { selectedKey?: string }) {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const [{ data: roles }, { data: modules }, { data: grants }] = await Promise.all([
    supabase.schema("iam").from("role").select("id, key, name, kind, privileged").is("archived_at", null).order("sort_order"),
    supabase.schema("core").from("module").select("key, name").order("sort_order"),
    supabase.schema("iam").from("role_permission").select("role_id, module_key, action, scope"),
  ]);
  const R = (roles as Role[] | null) ?? [];
  const M = (modules as Module[] | null) ?? [];
  const G = (grants as Grant[] | null) ?? [];
  const grantsFor = (roleId: string, module: string) => G.filter((g) => g.role_id === roleId && g.module_key === module);
  const editable = can(user.permissions, "iam", "manage", null, "all");
  const selected = R.find((r) => r.key === selectedKey);

  return (
    <>
      <Card>
        <CardHeader
          title="Rechtematrix"
          description="Stufe·Reichweite. Stufen: L lesen, B bearbeiten, F freigeben, V verwalten. Reichweite: a alle, b Bereich, o zugeordnet, t Team, e eigen, k Kunde."
        />
        <Table>
          <thead>
            <tr>
              <Th className="sticky left-0 z-[1]">Rolle</Th>
              {M.map((m) => (
                <Th key={m.key} className="whitespace-nowrap">
                  {m.name}
                </Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {R.map((r) => (
              <tr key={r.id} className={cn(r.key === selectedKey && "bg-primary-soft")}>
                <Td className="sticky left-0 z-[1] whitespace-nowrap bg-surface font-medium">
                  <Link href={`/verwaltung/rollen?rolle=${r.key}`} className="hover:underline">
                    {r.name}
                  </Link>
                  {r.privileged ? <span className="ml-1.5 text-[10px] text-muted">MFA</span> : null}
                </Td>
                {M.map((m) => (
                  <Td key={m.key} className="tabular whitespace-nowrap text-center text-xs">
                    {cell(grantsFor(r.id, m.key))}
                  </Td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      {selected ? (
        <Card className="mt-6">
          <CardHeader
            title={`Rolle bearbeiten: ${selected.name}`}
            description={
              editable
                ? "Änderungen wirken sofort für alle Nutzer mit dieser Rolle und werden protokolliert."
                : "Nur Nutzer mit Verwaltungsrecht für alle Bereiche können Rollenrechte ändern."
            }
            action={selected.privileged ? <Badge tone="primary">MFA-Pflicht</Badge> : undefined}
          />
          <Table>
            <thead>
              <tr>
                <Th>Modul</Th>
                <Th>Stufe</Th>
                <Th>Reichweite</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {M.map((m) => {
                const g = grantsFor(selected.id, m.key);
                const level = levelOf(g.map((x) => x.action));
                const formId = `f-${m.key}`;
                return (
                  <tr key={m.key}>
                    <Td className="font-medium">{m.name}</Td>
                    <Td>
                      <Select form={formId} name="level" defaultValue={level === "individuell" ? "L" : level} disabled={!editable} className="h-8 w-auto" aria-label={`Stufe für ${m.name}`}>
                        <option value="-">– kein Zugriff</option>
                        <option value="L">L · lesen</option>
                        <option value="B">B · bearbeiten</option>
                        <option value="F">F · freigeben</option>
                        <option value="V">V · verwalten</option>
                      </Select>
                      {level === "individuell" ? <span className="ml-2 text-xs text-warning">individuell</span> : null}
                    </Td>
                    <Td>
                      <Select form={formId} name="scope" defaultValue={g[0]?.scope ?? "unit"} disabled={!editable} className="h-8 w-auto" aria-label={`Reichweite für ${m.name}`}>
                        {SCOPES.map((s) => (
                          <option key={s} value={s}>
                            {SCOPE_LABELS[s].label}
                          </option>
                        ))}
                      </Select>
                    </Td>
                    <Td className="text-right">
                      {editable && selected.key !== "superadmin" ? (
                        <form id={formId} action={setModuleLevel}>
                          <input type="hidden" name="roleId" value={selected.id} />
                          <input type="hidden" name="roleKey" value={selected.key} />
                          <input type="hidden" name="module" value={m.key} />
                          <SubmitButton size="sm" variant="secondary">
                            Speichern
                          </SubmitButton>
                        </form>
                      ) : null}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
      ) : (
        <p className="mt-4 text-sm text-muted">Wähle eine Rolle in der Matrix, um ihre Rechte im Detail zu sehen.</p>
      )}
    </>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/verwaltung/rollen">["searchParams"] }) {
  const params = await searchParams;
  const { ok, fehler } = await flashFrom(searchParams);
  return (
    <>
      {ok ? <div className="mb-4"><Alert tone="success">{ok}</Alert></div> : null}
      {fehler ? <div className="mb-4"><Alert tone="danger">{fehler}</Alert></div> : null}
      <Matrix selectedKey={typeof params.rolle === "string" ? params.rolle : undefined} />
    </>
  );
}

export default function RolesPage({ searchParams }: PageProps<"/verwaltung/rollen">) {
  return (
    <>
      <PageHeader title="Rollen und Rechte" description="18 Startrollen aus dem freigegebenen Konzept, anpassbar je Modul" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}
