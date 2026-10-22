import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Protokolle" };

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Berlin" });

type Change = {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  table_schema: string;
  table_name: string;
  record_id: string | null;
  operation: string;
  changed_keys: string[] | null;
};
type SecurityEvent = { id: number; occurred_at: string; user_id: string | null; event: string; ip_address: string | null };

async function Logs() {
  const supabase = await createClient();
  const [{ data: changes }, { data: events }] = await Promise.all([
    supabase
      .schema("audit")
      .from("change_log")
      .select("id, occurred_at, actor_id, table_schema, table_name, record_id, operation, changed_keys")
      .order("occurred_at", { ascending: false })
      .limit(100),
    supabase
      .schema("audit")
      .from("security_event")
      .select("id, occurred_at, user_id, event, ip_address")
      .order("occurred_at", { ascending: false })
      .limit(100),
  ]);
  const C = (changes as Change[] | null) ?? [];
  const E = (events as SecurityEvent[] | null) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader title="Änderungsprotokoll" description="Die letzten 100 Änderungen. Einträge sind unveränderlich." />
        {C.length === 0 ? (
          <EmptyState title="Keine Einträge sichtbar" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Zeitpunkt</Th>
                <Th>Vorgang</Th>
                <Th>Tabelle</Th>
                <Th className="hidden lg:table-cell">Geänderte Felder</Th>
                <Th className="hidden xl:table-cell">Nutzer</Th>
              </tr>
            </thead>
            <tbody>
              {C.map((c) => (
                <tr key={c.id}>
                  <Td className="tabular whitespace-nowrap">{dateFormat.format(new Date(c.occurred_at))}</Td>
                  <Td>
                    <Badge tone={c.operation === "DELETE" ? "danger" : c.operation === "INSERT" ? "success" : "info"}>
                      {c.operation === "INSERT" ? "Angelegt" : c.operation === "UPDATE" ? "Geändert" : "Gelöscht"}
                    </Badge>
                  </Td>
                  <Td className="font-mono text-xs">
                    {c.table_schema}.{c.table_name}
                  </Td>
                  <Td className="hidden text-xs text-muted lg:table-cell">{c.changed_keys?.join(", ")}</Td>
                  <Td className="hidden font-mono text-xs text-muted xl:table-cell">{c.actor_id?.slice(0, 8) ?? "System"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader title="Sicherheitsprotokoll" description="Anmeldungen, MFA, Rechteänderungen" />
        {E.length === 0 ? (
          <EmptyState title="Keine Einträge sichtbar" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Zeitpunkt</Th>
                <Th>Ereignis</Th>
                <Th className="hidden md:table-cell">Nutzer</Th>
                <Th className="hidden md:table-cell">IP</Th>
              </tr>
            </thead>
            <tbody>
              {E.map((e) => (
                <tr key={e.id}>
                  <Td className="tabular whitespace-nowrap">{dateFormat.format(new Date(e.occurred_at))}</Td>
                  <Td>
                    <Badge tone={e.event.endsWith("failed") ? "warning" : "neutral"}>{e.event}</Badge>
                  </Td>
                  <Td className="hidden font-mono text-xs text-muted md:table-cell">{e.user_id?.slice(0, 8) ?? "–"}</Td>
                  <Td className="hidden font-mono text-xs text-muted md:table-cell">{e.ip_address ?? "–"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

export default function LogsPage() {
  return (
    <>
      <PageHeader title="Protokolle" description="Nachvollziehbarkeit aller Änderungen und sicherheitsrelevanten Ereignisse" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Logs />
      </Suspense>
    </>
  );
}
