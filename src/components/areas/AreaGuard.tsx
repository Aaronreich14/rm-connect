import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { AREA_HOME, homeArea, mayEnter, type Area } from "@/lib/home";

/** Führt Konten in ihren Bereich. Daten schützt unabhängig davon die Datenbank. */
export async function AreaGuard({ area }: { area: Area }) {
  const user = await getCurrentUser();
  if (!mayEnter(area, user)) redirect(AREA_HOME[homeArea(user)]);
  return null;
}
