"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { inviteAccount } from "@/lib/invite";
import { EMPLOYMENT_TYPES, isValidTaxId, normalizeIban } from "@/lib/personnel";
import { getEmployee } from "@/lib/personnel-data";
import { createClient } from "@/lib/supabase/server";

// Alle Aktionen laufen im Namen des angemeldeten Nutzers: Rechte prüfen
// Datenbankfunktionen und RLS. Die Prüfungen hier dienen nur klaren Meldungen.

const uuid = z.uuid();
const date = z.iso.date("Ungültiges Datum.");
const optional = (s: z.ZodType<string>) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : typeof v === "string" ? v.trim() : v), s.optional());
const employmentType = z.enum(Object.keys(EMPLOYMENT_TYPES) as [keyof typeof EMPLOYMENT_TYPES, ...(keyof typeof EMPLOYMENT_TYPES)[]]);
const akte = (id: string, tab?: string) => `/personal/${id}${tab ? `?tab=${tab}` : ""}`;

function done(path: string, text: string): never {
  revalidatePath("/personal", "layout");
  back(path, "ok", text);
}

// ---------------------------------------------------------------------------
// Anlegen und Stammdaten
// ---------------------------------------------------------------------------
const createSchema = z.object({
  firstName: z.string().trim().min(1, "Vorname fehlt.").max(100),
  lastName: z.string().trim().min(1, "Nachname fehlt.").max(100),
  personnelNumber: z.string().trim().min(1, "Personalnummer fehlt.").max(30),
  unitId: uuid,
  entryDate: date,
  employmentType,
  supervisorId: optional(uuid),
  email: optional(z.email("Ungültige E-Mail-Adresse.")),
});

export async function createEmployee(formData: FormData) {
  await getCurrentUser();
  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back("/personal/neu", "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.schema("hr").rpc("create_employee", {
    p_first_name: i.firstName,
    p_last_name: i.lastName,
    p_personnel_number: i.personnelNumber,
    p_business_unit: i.unitId,
    p_entry_date: i.entryDate,
    p_employment_type: i.employmentType,
    p_supervisor: i.supervisorId ?? null,
    p_business_email: i.email?.toLowerCase() ?? null,
  });
  if (error || !data) back("/personal/neu", "fehler", describeDbError(error));
  revalidatePath("/personal", "layout");
  redirect(`${akte(data as string, "eintritt")}&ok=${encodeURIComponent("Mitarbeiter angelegt. Die Einstellungs-Checkliste ist gestartet.")}`);
}

const updateSchema = z.object({
  employeeId: uuid,
  version: z.coerce.number().int(),
  firstName: z.string().trim().min(1, "Vorname fehlt.").max(100),
  lastName: z.string().trim().min(1, "Nachname fehlt.").max(100),
  personnelNumber: z.string().trim().min(1, "Personalnummer fehlt.").max(30),
  entryDate: date,
  employmentType,
  supervisorId: optional(uuid),
  email: optional(z.email("Ungültige E-Mail-Adresse.")),
  phone: optional(z.string().regex(/^[0-9 +()/-]{5,30}$/, "Ungültige Telefonnummer.")),
  status: z.enum(["onboarding", "active", "inactive"]),
});

export async function updateEmployee(formData: FormData) {
  await getCurrentUser();
  const parsed = updateSchema.safeParse(Object.fromEntries(formData));
  const id = String(formData.get("employeeId") ?? "");
  if (!parsed.success) back(akte(id), "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.schema("hr").rpc("update_employee", {
    p_employee: i.employeeId,
    p_version: i.version,
    p_first_name: i.firstName,
    p_last_name: i.lastName,
    p_business_email: i.email?.toLowerCase() ?? null,
    p_business_phone: i.phone ?? null,
    p_personnel_number: i.personnelNumber,
    p_entry_date: i.entryDate,
    p_employment_type: i.employmentType,
    p_supervisor: i.supervisorId ?? null,
    p_status: i.status,
  });
  if (error) back(akte(i.employeeId), "fehler", describeDbError(error));
  done(akte(i.employeeId), "Stammdaten gespeichert.");
}

// ---------------------------------------------------------------------------
// Privatdaten (vertraulich, Modul hr.file)
// ---------------------------------------------------------------------------
const privateSchema = z.object({
  employeeId: uuid,
  version: optional(z.string().regex(/^\d+$/)),
  birthDate: optional(date),
  street: optional(z.string().max(200)),
  postalCode: optional(z.string().regex(/^[0-9A-Za-z -]{3,10}$/, "Ungültige Postleitzahl.")),
  city: optional(z.string().max(100)),
  privatePhone: optional(z.string().regex(/^[0-9 +()/-]{5,30}$/, "Ungültige private Telefonnummer.")),
  privateEmail: optional(z.email("Ungültige private E-Mail-Adresse.")),
  emergencyContact: optional(z.string().max(200)),
  iban: optional(z.string()),
  taxId: optional(z.string()),
  socialSecurityNo: optional(z.string()),
});

export async function savePrivateData(formData: FormData) {
  await getCurrentUser();
  const id = String(formData.get("employeeId") ?? "");
  const path = akte(id, "privat");
  const parsed = privateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(path, "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;

  let iban: string | null = null;
  if (i.iban) {
    iban = normalizeIban(i.iban);
    if (!iban) back(path, "fehler", "Die IBAN ist ungültig (Prüfziffer stimmt nicht).");
  }
  const taxId = i.taxId?.replace(/\s+/g, "") ?? null;
  if (taxId && !isValidTaxId(taxId)) back(path, "fehler", "Die Steuer-ID ist ungültig (11 Ziffern mit Prüfziffer).");
  const ssn = i.socialSecurityNo?.replace(/\s+/g, "").toUpperCase() ?? null;
  if (ssn && !/^[0-9]{2}[0-9]{6}[A-Z][0-9]{3}$/.test(ssn)) back(path, "fehler", "Die Sozialversicherungsnummer hat nicht das Format 12 345678 A 123.");

  const values = {
    birth_date: i.birthDate ?? null,
    street: i.street ?? null,
    postal_code: i.postalCode ?? null,
    city: i.city ?? null,
    private_phone: i.privatePhone ?? null,
    private_email: i.privateEmail?.toLowerCase() ?? null,
    emergency_contact: i.emergencyContact ?? null,
    iban,
    tax_id: taxId,
    social_security_no: ssn,
  };
  const supabase = await createClient();
  const table = supabase.schema("hr").from("employee_private");
  const { data, error } = i.version
    ? await table.update({ ...values, version: Number(i.version) }).eq("employee_id", i.employeeId).select("employee_id")
    : await table.insert({ employee_id: i.employeeId, ...values }).select("employee_id");
  if (error) back(path, "fehler", describeDbError(error));
  if (!data?.length) back(path, "fehler", "Keine Berechtigung für die vertraulichen Daten.");
  done(path, "Privatdaten gespeichert.");
}

// ---------------------------------------------------------------------------
// Arbeitszeitmodell
// ---------------------------------------------------------------------------
const modelSchema = z.object({
  employeeId: uuid,
  validFrom: date,
  weeklyHours: z.coerce.number().min(0).max(60),
  vacationDays: z.coerce.number().min(0, "Urlaubstage ungültig.").max(60, "Höchstens 60 Urlaubstage."),
  note: optional(z.string().max(500)),
});

export async function addWorkTimeModel(formData: FormData) {
  await getCurrentUser();
  const id = String(formData.get("employeeId") ?? "");
  const path = akte(id, "arbeitszeit");
  const parsed = modelSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(path, "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;
  const daily = Array.from({ length: 7 }, (_, d) => {
    const raw = String(formData.get(`day${d}`) ?? "0").replace(",", ".");
    const n = Number(raw);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
  });
  if (daily.some((h) => Number.isNaN(h) || h < 0 || h > 10)) back(path, "fehler", "Tagesstunden müssen zwischen 0 und 10 liegen.");
  const sum = daily.reduce((a, b) => a + b, 0);
  if (Math.abs(sum - i.weeklyHours) > 0.02) {
    back(path, "fehler", `Die Tagesstunden ergeben ${sum.toLocaleString("de-DE")} h, die Wochenstunden sind ${i.weeklyHours.toLocaleString("de-DE")} h.`);
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("hr")
    .from("work_time_model")
    .insert({ employee_id: i.employeeId, valid_from: i.validFrom, weekly_hours: i.weeklyHours, daily_hours: daily, vacation_days: i.vacationDays, note: i.note ?? null })
    .select("id");
  if (error) back(path, "fehler", error.code === "23505" ? "Ab diesem Datum gibt es bereits ein Modell." : describeDbError(error));
  if (!data?.length) back(path, "fehler", "Keine Berechtigung.");
  done(path, "Arbeitszeitmodell gespeichert.");
}

export async function deleteWorkTimeModel(formData: FormData) {
  await getCurrentUser();
  const id = String(formData.get("employeeId") ?? "");
  const modelId = uuid.safeParse(formData.get("modelId"));
  const path = akte(id, "arbeitszeit");
  if (!modelId.success) back(path, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("hr").from("work_time_model").delete().eq("id", modelId.data).select("id");
  if (error) back(path, "fehler", describeDbError(error));
  if (!data?.length) back(path, "fehler", "Nur zukünftige Modelle können gelöscht werden.");
  done(path, "Geplantes Arbeitszeitmodell gelöscht.");
}

// ---------------------------------------------------------------------------
// Ein- und Austritt
// ---------------------------------------------------------------------------
export async function toggleChecklistStep(formData: FormData) {
  await getCurrentUser();
  const id = String(formData.get("employeeId") ?? "");
  const tab = formData.get("tab") === "austritt" ? "austritt" : "eintritt";
  const step = uuid.safeParse(formData.get("stepId"));
  const path = akte(id, tab);
  if (!step.success) back(path, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { error } = await supabase.schema("hr").rpc("set_checklist_step", { p_step: step.data, p_done: formData.get("done") === "1" });
  if (error) back(path, "fehler", describeDbError(error));
  revalidatePath("/personal", "layout");
  redirect(path);
}

export async function startOffboarding(formData: FormData) {
  await getCurrentUser();
  const id = String(formData.get("employeeId") ?? "");
  const path = akte(id, "austritt");
  const exit = date.safeParse(formData.get("exitDate"));
  if (!uuid.safeParse(id).success || !exit.success) back(path, "fehler", "Bitte ein gültiges Austrittsdatum angeben.");
  const supabase = await createClient();
  const { error } = await supabase.schema("hr").rpc("start_offboarding", { p_employee: id, p_exit_date: exit.data });
  if (error) back(path, "fehler", describeDbError(error));
  done(path, "Austritt eingeleitet. Die Austritts-Checkliste ist gestartet.");
}

// ---------------------------------------------------------------------------
// Zugang zur App
// ---------------------------------------------------------------------------
const accessSchema = z.object({ employeeId: uuid, roleId: uuid, unitId: uuid, email: z.email("Ungültige E-Mail-Adresse.") });

export async function inviteEmployee(formData: FormData) {
  const actor = await getCurrentUser();
  const id = String(formData.get("employeeId") ?? "");
  const path = akte(id, "zugang");
  const parsed = accessSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(path, "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;

  const supabase = await createClient();
  const [{ data: emp }, overview] = await Promise.all([
    supabase.schema("hr").from("employee").select("id, user_id, person_id").eq("id", i.employeeId).maybeSingle(),
    getEmployee(i.employeeId),
  ]);
  if (!emp || !overview) back(path, "fehler", "Mitarbeiter nicht gefunden.");
  if (emp.user_id) back(path, "fehler", "Der Mitarbeiter hat bereits einen Zugang.");

  const result = await inviteAccount(actor.id, {
    firstName: overview.first_name,
    lastName: overview.last_name,
    email: i.email.trim().toLowerCase(),
    unitId: i.unitId,
    roleId: i.roleId,
    personId: emp.person_id as string,
  });
  if (!result.ok) back(path, "fehler", result.error);
  const { error } = await supabase.schema("hr").rpc("link_user_account", { p_employee: i.employeeId, p_user: result.userId });
  if (error) back(path, "fehler", `Einladung versendet, aber Verknüpfung fehlgeschlagen: ${describeDbError(error)}`);
  done(path, "Einladung versendet. Der Zugang ist mit dem Mitarbeiter verknüpft.");
}
