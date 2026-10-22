import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { PermissionRow } from "@/lib/permissions";

export type CurrentUser = {
  id: string;
  firstName: string;
  lastName: string;
  displayName: string;
  initials: string;
  locale: string;
  kind: "internal" | "customer";
  status: "invited" | "active" | "locked" | "deactivated";
  mfaRequired: boolean;
  aal: string;
  permissions: PermissionRow[];
};

type AccountRow = {
  user_id: string;
  first_name: string;
  last_name: string;
  preferred_locale: string;
  kind: CurrentUser["kind"];
  status: CurrentUser["status"];
  mfa_required: boolean;
  aal: string;
};

/**
 * Data Access Layer: liest Sitzung, Konto und wirksame Rechte einmal pro Anfrage.
 * Leitet um, wenn keine gültige Sitzung, kein aktives Konto oder ein fehlender
 * zweiter Faktor vorliegt. Die Datenbank erzwingt dieselben Regeln zusätzlich.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser> => {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  if (!claimsData?.claims) redirect("/login");

  const { data: accounts, error } = await supabase.schema("core").rpc("my_account");
  const account = (accounts as AccountRow[] | null)?.[0];
  if (error || !account) redirect("/login?fehler=konto");
  if (account.status === "locked" || account.status === "deactivated") redirect("/login?fehler=gesperrt");
  if (account.mfa_required && account.aal !== "aal2") redirect("/login/mfa");

  const { data: permissions } = await supabase.schema("iam").rpc("my_permissions");

  return {
    id: account.user_id,
    firstName: account.first_name,
    lastName: account.last_name,
    displayName: `${account.first_name} ${account.last_name}`,
    initials: `${account.first_name[0] ?? ""}${account.last_name[0] ?? ""}`.toUpperCase(),
    locale: account.preferred_locale,
    kind: account.kind,
    status: account.status,
    mfaRequired: account.mfa_required,
    aal: account.aal,
    permissions: (permissions as PermissionRow[] | null) ?? [],
  };
});
