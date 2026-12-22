import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Archive, ArrowLeft, CheckCircle2, Circle, Download, Eye, Lock, Upload } from "lucide-react";
import { archiveFileDocument, uploadFileDocument, uploadFileVersion } from "@/app/actions/hr-file";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { cn } from "@/components/ui/cn";
import { getCurrentUser } from "@/lib/auth";
import { currentVersion, listDocuments } from "@/lib/document-data";
import { ACCEPT_ATTRIBUTE, DOCUMENT_CATEGORIES, FILE_CATEGORIES, formatBytes, type DocumentCategory } from "@/lib/documents";
import { flashFrom } from "@/lib/flash";
import { can } from "@/lib/permissions";
import { distributeHours, EMPLOYEE_STATUS, EMPLOYMENT_TYPES, RESPONSIBLE, WEEKDAYS } from "@/lib/personnel";
import { getEmployee, listSupervisorOptions, type EmployeeRow } from "@/lib/personnel-data";
import { createClient } from "@/lib/supabase/server";
import { getVisibleUnits } from "@/lib/units";
import {
  addWorkTimeModel,
  deleteWorkTimeModel,
  inviteEmployee,
  savePrivateData,
  startOffboarding,
  toggleChecklistStep,
  updateEmployee,
} from "../actions";

export const metadata: Metadata = { title: "Personalakte" };

const TABS = {
  uebersicht: "Stammdaten",
  privat: "Privatdaten",
  arbeitszeit: "Arbeitszeit",
  eintritt: "Eintritt",
  austritt: "Austritt",
  zugang: "Zugang",
  akte: "Dokumente",
} as const;
type Tab = keyof typeof TABS;

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });
const dateTimeFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
const formatDate = (d: string) => dateFormat.format(new Date(`${d}T12:00:00Z`));
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const num = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 2 });

type Rights = { update: boolean; fileView: boolean; fileUpdate: boolean; fileArchive: boolean; timeView: boolean };

async function loadRights(employeeId: string): Promise<Rights> {
  const supabase = await createClient();
  const check = (module: string, action: string) =>
    supabase.schema("iam").rpc("can_access_employee", { p_module: module, p_action: action, p_employee: employeeId });
  const [u, fv, fu, fa, tv] = await Promise.all([
    check("hr.employee", "update"), check("hr.file", "view"), check("hr.file", "update"), check("hr.file", "archive"), check("time", "view"),
  ]);
  return { update: u.data === true, fileView: fv.data === true, fileUpdate: fu.data === true, fileArchive: fa.data === true, timeView: tv.data === true };
}

// ---------------------------------------------------------------------------
// Stammdaten
// ---------------------------------------------------------------------------
async function MasterData({ e, rights }: { e: EmployeeRow; rights: Rights }) {
  const supervisors = rights.update ? await listSupervisorOptions() : [];
  const disabled = !rights.update || e.status === "left";
  return (
    <Card>
      <CardHeader
        title="Stammdaten"
        description={disabled ? "Nur lesen. Änderungen sind dir nicht erlaubt oder der Mitarbeiter ist ausgeschieden." : "Änderungen werden protokolliert."}
      />
      <form action={updateEmployee} className="grid gap-4 p-5 md:grid-cols-2">
        <input type="hidden" name="employeeId" value={e.id} />
        <input type="hidden" name="version" value={e.version} />
        <fieldset disabled={disabled} className="contents">
          <Field label="Vorname" htmlFor="firstName">
            <Input id="firstName" name="firstName" required maxLength={100} defaultValue={e.first_name} />
          </Field>
          <Field label="Nachname" htmlFor="lastName">
            <Input id="lastName" name="lastName" required maxLength={100} defaultValue={e.last_name} />
          </Field>
          <Field label="Personalnummer" htmlFor="personnelNumber">
            <Input id="personnelNumber" name="personnelNumber" required maxLength={30} defaultValue={e.personnel_number} />
          </Field>
          <Field label="Eintrittsdatum" htmlFor="entryDate">
            <Input id="entryDate" name="entryDate" type="date" required defaultValue={e.entry_date} />
          </Field>
          <Field label="Beschäftigungsart" htmlFor="employmentType">
            <Select id="employmentType" name="employmentType" defaultValue={e.employment_type}>
              {Object.entries(EMPLOYMENT_TYPES).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
          <Field label="Status" htmlFor="status">
            <Select id="status" name="status" defaultValue={e.status === "left" ? "inactive" : e.status}>
              <option value="onboarding">{EMPLOYEE_STATUS.onboarding.label}</option>
              <option value="active">{EMPLOYEE_STATUS.active.label}</option>
              <option value="inactive">{EMPLOYEE_STATUS.inactive.label}</option>
            </Select>
          </Field>
          <Field label="Führungskraft" htmlFor="supervisorId">
            <Select id="supervisorId" name="supervisorId" defaultValue={e.supervisor_id ?? ""}>
              <option value="">keine</option>
              {supervisors
                .filter((s) => s.id !== e.id)
                .map((s) => (
                  <option key={s.id} value={s.id}>{s.last_name}, {s.first_name} ({s.personnel_number})</option>
                ))}
              {e.supervisor_id && !supervisors.some((s) => s.id === e.supervisor_id) ? <option value={e.supervisor_id}>(nicht sichtbar)</option> : null}
            </Select>
          </Field>
          <Field label="Geschäftliche E-Mail" htmlFor="email">
            <Input id="email" name="email" type="email" defaultValue={e.business_email ?? ""} />
          </Field>
          <Field label="Geschäftliches Telefon" htmlFor="phone">
            <Input id="phone" name="phone" type="tel" defaultValue={e.business_phone ?? ""} />
          </Field>
          {!disabled ? (
            <div className="md:col-span-2">
              <SubmitButton>Speichern</SubmitButton>
            </div>
          ) : null}
        </fieldset>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Privatdaten
// ---------------------------------------------------------------------------
type PrivateRow = {
  birth_date: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  private_phone: string | null;
  private_email: string | null;
  emergency_contact: string | null;
  iban: string | null;
  tax_id: string | null;
  social_security_no: string | null;
  version: number;
};

async function PrivateData({ e, rights }: { e: EmployeeRow; rights: Rights }) {
  if (!rights.fileView) {
    return <Alert tone="info">Privatdaten sind vertraulich und nur für die Personalabteilung und die Geschäftsführung sichtbar.</Alert>;
  }
  const supabase = await createClient();
  const { data } = await supabase.schema("hr").from("employee_private").select("*").eq("employee_id", e.id).maybeSingle();
  const p = data as PrivateRow | null;
  const ibanGrouped = p?.iban?.replace(/(.{4})/g, "$1 ").trim() ?? "";
  return (
    <Card>
      <CardHeader title="Privatdaten (vertraulich)" description="Jeder Zugriff auf Änderungen wird protokolliert. Im Protokoll erscheinen keine Werte." />
      <form action={savePrivateData} className="grid gap-4 p-5 md:grid-cols-2" autoComplete="off">
        <input type="hidden" name="employeeId" value={e.id} />
        {p ? <input type="hidden" name="version" value={p.version} /> : null}
        <fieldset disabled={!rights.fileUpdate} className="contents">
          <Field label="Geburtsdatum" htmlFor="birthDate">
            <Input id="birthDate" name="birthDate" type="date" defaultValue={p?.birth_date ?? ""} />
          </Field>
          <Field label="Notfallkontakt" htmlFor="emergencyContact" hint="Name und Telefonnummer">
            <Input id="emergencyContact" name="emergencyContact" maxLength={200} defaultValue={p?.emergency_contact ?? ""} />
          </Field>
          <Field label="Straße und Hausnummer" htmlFor="street">
            <Input id="street" name="street" maxLength={200} defaultValue={p?.street ?? ""} />
          </Field>
          <div className="grid grid-cols-[8rem_1fr] gap-4">
            <Field label="PLZ" htmlFor="postalCode">
              <Input id="postalCode" name="postalCode" maxLength={10} defaultValue={p?.postal_code ?? ""} />
            </Field>
            <Field label="Ort" htmlFor="city">
              <Input id="city" name="city" maxLength={100} defaultValue={p?.city ?? ""} />
            </Field>
          </div>
          <Field label="Private Telefonnummer" htmlFor="privatePhone">
            <Input id="privatePhone" name="privatePhone" type="tel" defaultValue={p?.private_phone ?? ""} />
          </Field>
          <Field label="Private E-Mail" htmlFor="privateEmail">
            <Input id="privateEmail" name="privateEmail" type="email" defaultValue={p?.private_email ?? ""} />
          </Field>
          <Field label="IBAN" htmlFor="iban" hint="Die Prüfziffer wird geprüft.">
            <Input id="iban" name="iban" defaultValue={ibanGrouped} className="font-mono" />
          </Field>
          <Field label="Steuer-ID" htmlFor="taxId" hint="11 Ziffern">
            <Input id="taxId" name="taxId" inputMode="numeric" defaultValue={p?.tax_id ?? ""} className="font-mono" />
          </Field>
          <Field label="Sozialversicherungsnummer" htmlFor="socialSecurityNo">
            <Input id="socialSecurityNo" name="socialSecurityNo" defaultValue={p?.social_security_no ?? ""} className="font-mono" />
          </Field>
          {rights.fileUpdate ? (
            <div className="md:col-span-2">
              <SubmitButton>Privatdaten speichern</SubmitButton>
            </div>
          ) : null}
        </fieldset>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Arbeitszeit
// ---------------------------------------------------------------------------
type Model = { id: string; valid_from: string; weekly_hours: number; daily_hours: number[]; vacation_days: number; note: string | null };

async function WorkTime({ e, rights }: { e: EmployeeRow; rights: Rights }) {
  const supabase = await createClient();
  const { data } = await supabase.schema("hr").from("work_time_model").select("*").eq("employee_id", e.id).order("valid_from", { ascending: false });
  const models = (data as Model[] | null) ?? [];
  const now = today();
  const currentId = models.find((m) => m.valid_from <= now)?.id;
  const suggestion = distributeHours(40, [true, true, true, true, true, false, false]);
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader title="Arbeitszeitmodelle" description="Grundlage für Sollzeit, Zeitkonto und Urlaubsanspruch. Ein neues Modell gilt ab seinem Startdatum." />
        {models.length === 0 ? (
          <EmptyState title="Noch kein Arbeitszeitmodell" text="Ohne Modell kann keine Sollzeit berechnet werden." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Gültig ab</Th>
                <Th>Woche</Th>
                {WEEKDAYS.map((d) => (
                  <Th key={d} className="hidden text-right md:table-cell">{d}</Th>
                ))}
                <Th className="text-right">Urlaub</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {models.map((m) => (
                <tr key={m.id}>
                  <Td className="tabular">
                    {formatDate(m.valid_from)}
                    {m.id === currentId ? <Badge tone="success" className="ml-2">aktuell</Badge> : null}
                    {m.valid_from > now ? <Badge tone="info" className="ml-2">geplant</Badge> : null}
                  </Td>
                  <Td className="tabular">{num(m.weekly_hours)} h</Td>
                  {m.daily_hours.map((h, i) => (
                    <Td key={i} className="hidden text-right tabular text-muted md:table-cell">{h ? num(h) : "–"}</Td>
                  ))}
                  <Td className="text-right tabular">{num(m.vacation_days)} Tage</Td>
                  <Td className="text-right">
                    {rights.update && m.valid_from > now ? (
                      <form action={deleteWorkTimeModel}>
                        <input type="hidden" name="employeeId" value={e.id} />
                        <input type="hidden" name="modelId" value={m.id} />
                        <SubmitButton size="sm" variant="ghost">Löschen</SubmitButton>
                      </form>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {rights.update && e.status !== "left" ? (
        <Card>
          <CardHeader title="Neues Modell" description="Vorbelegt mit 40 Stunden an fünf Tagen. Die Summe der Tage muss den Wochenstunden entsprechen." />
          <form action={addWorkTimeModel} className="flex flex-col gap-4 p-5">
            <input type="hidden" name="employeeId" value={e.id} />
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Gültig ab" htmlFor="validFrom">
                <Input id="validFrom" name="validFrom" type="date" required defaultValue={models.length ? now : e.entry_date} />
              </Field>
              <Field label="Wochenstunden" htmlFor="weeklyHours">
                <Input id="weeklyHours" name="weeklyHours" type="number" step="0.25" min={0} max={60} required defaultValue={40} />
              </Field>
              <Field label="Urlaubstage pro Jahr" htmlFor="vacationDays">
                <Input id="vacationDays" name="vacationDays" type="number" step="0.5" min={0} max={60} required defaultValue={30} />
              </Field>
            </div>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-text">Stunden je Wochentag</legend>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                {WEEKDAYS.map((d, i) => (
                  <label key={d} className="flex flex-col gap-1 text-xs text-muted">
                    {d}
                    <Input name={`day${i}`} type="number" step="0.25" min={0} max={10} defaultValue={suggestion[i]} aria-label={`Stunden ${d}`} />
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label="Bemerkung (optional)" htmlFor="note">
              <Input id="note" name="note" maxLength={500} />
            </Field>
            <div>
              <SubmitButton>Modell speichern</SubmitButton>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ein- und Austritt
// ---------------------------------------------------------------------------
type Step = { id: string; sort_order: number; title: string; responsible: keyof typeof RESPONSIBLE; done_at: string | null };
type Checklist = { id: string; kind: "onboarding" | "offboarding"; started_at: string; completed_at: string | null; steps: Step[] };

async function Checklists({ e, rights, kind }: { e: EmployeeRow; rights: Rights; kind: Checklist["kind"] }) {
  const supabase = await createClient();
  const { data } = await supabase
    .schema("hr")
    .from("employee_checklist")
    .select("id, kind, started_at, completed_at, steps:employee_checklist_step(id, sort_order, title, responsible, done_at)")
    .eq("employee_id", e.id)
    .eq("kind", kind)
    .order("started_at", { ascending: false });
  const lists = (data as Checklist[] | null) ?? [];
  const tab = kind === "onboarding" ? "eintritt" : "austritt";

  return (
    <div className="flex flex-col gap-4">
      {kind === "offboarding" && rights.update && e.status !== "left" && !lists.some((l) => !l.completed_at) ? (
        <Card>
          <CardHeader title="Austritt einleiten" description="Setzt das Austrittsdatum und startet die Austritts-Checkliste. Nach dem letzten Schritt gilt der Mitarbeiter ab dem Austrittsdatum als ausgeschieden." />
          <form action={startOffboarding} className="flex flex-wrap items-end gap-3 p-5">
            <input type="hidden" name="employeeId" value={e.id} />
            <Field label="Austrittsdatum" htmlFor="exitDate">
              <Input id="exitDate" name="exitDate" type="date" required min={e.entry_date} />
            </Field>
            <SubmitButton variant="danger">Austritt einleiten</SubmitButton>
          </form>
        </Card>
      ) : null}
      {lists.length === 0 ? (
        <Card>
          <EmptyState title={kind === "onboarding" ? "Keine Einstellungs-Checkliste" : "Kein Austritt eingeleitet"} />
        </Card>
      ) : null}
      {lists.map((l) => {
        const steps = [...l.steps].sort((a, b) => a.sort_order - b.sort_order);
        const doneCount = steps.filter((s) => s.done_at).length;
        const open = !l.completed_at;
        return (
          <Card key={l.id}>
            <CardHeader
              title={kind === "onboarding" ? "Einstellung" : "Austritt"}
              description={`Gestartet ${dateTimeFormat.format(new Date(l.started_at))} · ${doneCount} von ${steps.length} erledigt${l.completed_at ? ` · abgeschlossen ${dateTimeFormat.format(new Date(l.completed_at))}` : ""}`}
              action={<Badge tone={open ? "info" : "success"}>{open ? "Offen" : "Abgeschlossen"}</Badge>}
            />
            <ul className="divide-y divide-border">
              {steps.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-5 py-3">
                  {open && rights.update ? (
                    <form action={toggleChecklistStep}>
                      <input type="hidden" name="employeeId" value={e.id} />
                      <input type="hidden" name="stepId" value={s.id} />
                      <input type="hidden" name="tab" value={tab} />
                      <input type="hidden" name="done" value={s.done_at ? "0" : "1"} />
                      <button
                        type="submit"
                        className="flex size-8 items-center justify-center rounded-md hover:bg-raised"
                        aria-label={s.done_at ? `${s.title}: als offen markieren` : `${s.title}: als erledigt markieren`}
                      >
                        {s.done_at ? <CheckCircle2 className="size-5 text-success" aria-hidden /> : <Circle className="size-5 text-muted" aria-hidden />}
                      </button>
                    </form>
                  ) : s.done_at ? (
                    <CheckCircle2 className="size-5 text-success" aria-label="erledigt" />
                  ) : (
                    <Circle className="size-5 text-muted" aria-label="offen" />
                  )}
                  <span className={cn("flex-1 text-sm", s.done_at && "text-muted line-through")}>{s.title}</span>
                  <Badge>{RESPONSIBLE[s.responsible]}</Badge>
                  {s.done_at ? <span className="hidden text-xs text-muted sm:inline">{dateTimeFormat.format(new Date(s.done_at))}</span> : null}
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Zugang
// ---------------------------------------------------------------------------
type Role = { id: string; key: string; name: string; kind: string; privileged: boolean };

async function Access({ e }: { e: EmployeeRow }) {
  if (e.user_id) {
    return (
      <Card>
        <CardHeader title="App-Zugang" description="Rollen und Sperren verwaltest du unter Verwaltung › Benutzer." />
        <div className="flex items-center gap-3 p-5 text-sm">
          Status:
          <Badge tone={e.account_status === "active" ? "success" : e.account_status === "invited" ? "info" : "warning"}>
            {e.account_status === "active" ? "Aktiv" : e.account_status === "invited" ? "Eingeladen" : (e.account_status ?? "unbekannt")}
          </Badge>
          <Link href="/verwaltung/benutzer" className="text-primary hover:underline">Zur Benutzerverwaltung</Link>
        </div>
      </Card>
    );
  }
  if (e.status === "left") return <Alert tone="info">Ausgeschiedene Mitarbeiter erhalten keinen Zugang.</Alert>;
  const [user, units] = await Promise.all([getCurrentUser(), getVisibleUnits()]);
  const inviteUnits = units.filter((u) => can(user.permissions, "iam", "create", u.id));
  if (inviteUnits.length === 0) return <Alert tone="info">Der Mitarbeiter hat noch keinen Zugang. Einladen darf die Verwaltung.</Alert>;
  const supabase = await createClient();
  const { data } = await supabase.schema("iam").from("role").select("id, key, name, kind, privileged").is("archived_at", null).order("sort_order");
  const roles = ((data as Role[] | null) ?? []).filter((r) => r.kind === "internal" && !r.privileged);
  return (
    <Card>
      <CardHeader title="Zugang zur App einladen" description="Die Person erhält eine E-Mail und legt ihr Passwort selbst fest. Höhere Rollen vergibst du danach in der Benutzerverwaltung." />
      <form action={inviteEmployee} className="grid gap-4 p-5 md:grid-cols-3 md:items-end">
        <input type="hidden" name="employeeId" value={e.id} />
        <Field label="E-Mail" htmlFor="inviteEmail">
          <Input id="inviteEmail" name="email" type="email" required defaultValue={e.business_email ?? ""} />
        </Field>
        <Field label="Bereich" htmlFor="inviteUnit">
          <Select id="inviteUnit" name="unitId" defaultValue={inviteUnits.find((u) => u.id === e.primary_unit_id)?.id ?? inviteUnits[0].id}>
            {inviteUnits.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Rolle" htmlFor="inviteRole">
          <Select id="inviteRole" name="roleId" defaultValue={roles.find((r) => r.key === "mitarbeiter")?.id}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </Select>
        </Field>
        <div className="md:col-span-3">
          <SubmitButton pendingText="Einladung wird versendet …">Einladung senden</SubmitButton>
        </div>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Dokumente der Personalakte
// ---------------------------------------------------------------------------
async function FileDocuments({ e, rights }: { e: EmployeeRow; rights: Rights }) {
  if (!rights.fileView) {
    return <Alert tone="info">Die Dokumente der Personalakte sieht nur die Personalabteilung.</Alert>;
  }
  const documents = await listDocuments({ module: "hr.file", ownerId: e.id });
  return (
    <>
      {rights.fileUpdate ? (
        <Card>
          <CardHeader title="Dokument ablegen" description="PDF, JPG, PNG, Word oder Excel bis 20 MB. Die Person wird benachrichtigt und sieht das Dokument in der App, außer es ist nur für die Personalabteilung." />
          <form action={uploadFileDocument} className="grid gap-4 p-5 md:grid-cols-2 lg:grid-cols-3">
            <input type="hidden" name="employeeId" value={e.id} />
            <Field label="Titel" htmlFor="f-title"><Input id="f-title" name="title" required maxLength={200} placeholder="z. B. Arbeitsvertrag" /></Field>
            <Field label="Kategorie" htmlFor="f-category">
              <Select id="f-category" name="category" defaultValue="vertrag">
                {FILE_CATEGORIES.map((k) => (
                  <option key={k} value={k}>{DOCUMENT_CATEGORIES[k]}</option>
                ))}
              </Select>
            </Field>
            <Field label="Datei" htmlFor="f-datei"><Input id="f-datei" name="datei" type="file" required accept={ACCEPT_ATTRIBUTE} className="py-1.5" /></Field>
            <Field label="Beschreibung (optional)" htmlFor="f-description"><Input id="f-description" name="description" maxLength={2000} /></Field>
            <div className="flex flex-col justify-end gap-3 lg:col-span-2">
              <label className="flex items-center gap-2 text-sm text-text">
                <input type="checkbox" name="confidential" className="size-4 accent-[var(--primary)]" />
                Nur für die Personalabteilung (nicht in der App der Person)
              </label>
              <SubmitButton className="self-start">
                <Upload className="size-4" aria-hidden /> In Personalakte ablegen
              </SubmitButton>
            </div>
          </form>
        </Card>
      ) : null}
      <Card>
        <CardHeader title="Dokumente" description="Archivierte Dokumente bleiben für die Aufbewahrungsfrist gespeichert. Jeder Abruf wird protokolliert." />
        {documents.length === 0 ? (
          <EmptyState title="Noch keine Dokumente" text="Verträge, Bescheinigungen und Nachweise dieser Person erscheinen hier." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Dokument</Th>
                <Th className="hidden md:table-cell">Kategorie</Th>
                <Th>Version</Th>
                <Th className="hidden md:table-cell">Abgelegt</Th>
                <Th><span className="sr-only">Aktionen</span></Th>
              </tr>
            </thead>
            <tbody>
              {documents.map((d) => {
                const v = currentVersion(d);
                return (
                  <tr key={d.id}>
                    <Td>
                      <div className="flex flex-wrap items-center gap-2 font-medium">
                        {d.title}
                        {d.confidential ? <Badge tone="warning"><Lock className="size-3" aria-hidden /> Nur Personalabteilung</Badge> : null}
                      </div>
                      {d.description ? <p className="mt-0.5 text-xs text-muted">{d.description}</p> : null}
                      {v ? <p className="mt-0.5 text-xs text-muted">{v.file_name} · {formatBytes(v.size_bytes)}</p> : null}
                    </Td>
                    <Td className="hidden md:table-cell">{DOCUMENT_CATEGORIES[d.category as DocumentCategory] ?? d.category}</Td>
                    <Td className="tabular">{d.current_version}</Td>
                    <Td className="tabular hidden whitespace-nowrap md:table-cell">{dateFormat.format(new Date(d.created_at))}</Td>
                    <Td>
                      <div className="flex items-center justify-end gap-1">
                        <a href={`/dokumente/${d.id}/datei?ansehen=1`} target="_blank" rel="noopener" className={buttonClass("ghost", "sm")} title="Ansehen">
                          <Eye className="size-4" aria-hidden /><span className="sr-only">{d.title} ansehen</span>
                        </a>
                        <a href={`/dokumente/${d.id}/datei`} className={buttonClass("ghost", "sm")} title="Herunterladen">
                          <Download className="size-4" aria-hidden /><span className="sr-only">{d.title} herunterladen</span>
                        </a>
                        {rights.fileUpdate ? (
                          <details className="relative">
                            <summary className={buttonClass("ghost", "sm", "cursor-pointer list-none")} title="Neue Version">
                              <Upload className="size-4" aria-hidden /><span className="sr-only">Neue Version von {d.title}</span>
                            </summary>
                            <form action={uploadFileVersion} className="absolute right-0 z-10 mt-1 flex w-72 flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-lg">
                              <input type="hidden" name="id" value={d.id} />
                              <input type="hidden" name="unitId" value={d.business_unit_id} />
                              <input type="hidden" name="employeeId" value={e.id} />
                              <Field label="Neue Version" htmlFor={`v-${d.id}`}>
                                <Input id={`v-${d.id}`} name="datei" type="file" required accept={ACCEPT_ATTRIBUTE} className="py-1.5" />
                              </Field>
                              <SubmitButton size="sm">Version speichern</SubmitButton>
                            </form>
                          </details>
                        ) : null}
                        {rights.fileArchive ? (
                          <form action={archiveFileDocument}>
                            <input type="hidden" name="id" value={d.id} />
                            <input type="hidden" name="version" value={d.version} />
                            <input type="hidden" name="employeeId" value={e.id} />
                            <button type="submit" className={buttonClass("ghost", "sm")} title="Archivieren">
                              <Archive className="size-4" aria-hidden /><span className="sr-only">{d.title} archivieren</span>
                            </button>
                          </form>
                        ) : null}
                      </div>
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

// ---------------------------------------------------------------------------
async function EmployeeFile({ params, searchParams }: PageProps<"/personal/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const e = await getEmployee(id);
  if (!e) notFound();
  const [rights, flash, units] = await Promise.all([loadRights(id), flashFrom(searchParams), getVisibleUnits()]);
  const tab: Tab = typeof sp.tab === "string" && sp.tab in TABS ? (sp.tab as Tab) : "uebersicht";
  const status = EMPLOYEE_STATUS[e.status];
  const unitNames = (e.unit_ids ?? []).map((u) => units.find((x) => x.id === u)?.name).filter(Boolean).join(", ");

  return (
    <>
      <Link href="/personal" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft className="size-4" aria-hidden /> Alle Mitarbeiter
      </Link>
      <PageHeader
        title={`${e.first_name} ${e.last_name}`}
        description={`${e.personnel_number} · ${unitNames || "kein Bereich"} · ${EMPLOYMENT_TYPES[e.employment_type]} · seit ${formatDate(e.entry_date)}${e.exit_date ? ` · Austritt ${formatDate(e.exit_date)}` : ""}`}
        actions={
          <div className="flex items-center gap-3">
            {rights.timeView ? <Link href={`/zeiterfassung/${id}`} className="text-sm text-primary hover:underline">Zeiten</Link> : null}
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
        }
      />
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-border" aria-label="Bereiche der Akte">
        {(Object.keys(TABS) as Tab[]).filter((t) => t !== "akte" || rights.fileView).map((t) => (
          <Link
            key={t}
            href={t === "uebersicht" ? `/personal/${id}` : `/personal/${id}?tab=${t}`}
            aria-current={t === tab ? "page" : undefined}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium",
              t === tab ? "border-primary text-primary" : "border-transparent text-muted hover:text-text",
            )}
          >
            {TABS[t]}
          </Link>
        ))}
      </nav>
      <div className="flex flex-col gap-4">
        {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
        {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
        {tab === "uebersicht" ? <MasterData e={e} rights={rights} /> : null}
        {tab === "privat" ? <PrivateData e={e} rights={rights} /> : null}
        {tab === "arbeitszeit" ? <WorkTime e={e} rights={rights} /> : null}
        {tab === "eintritt" ? <Checklists e={e} rights={rights} kind="onboarding" /> : null}
        {tab === "austritt" ? <Checklists e={e} rights={rights} kind="offboarding" /> : null}
        {tab === "zugang" ? <Access e={e} /> : null}
        {tab === "akte" ? <FileDocuments e={e} rights={rights} /> : null}
      </div>
    </>
  );
}

export default function EmployeeFilePage(props: PageProps<"/personal/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <EmployeeFile {...props} />
    </Suspense>
  );
}
