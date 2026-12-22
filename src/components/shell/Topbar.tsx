import Link from "next/link";
import { redirect } from "next/navigation";
import { LogOut, Search, Smartphone, UserRound } from "lucide-react";
import { signOut } from "@/app/actions/session";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { getCurrentUser } from "@/lib/auth";
import { AREA_HOME, homeArea, mayEnter } from "@/lib/home";
import { brandKeyFor } from "@/lib/brand";
import { getSelectedUnit, getVisibleUnits } from "@/lib/units";
import { ThemeToggle } from "./ThemeToggle";
import { UnitSwitcher } from "./UnitSwitcher";

export async function TopbarContent() {
  const [user, units, selected] = await Promise.all([getCurrentUser(), getVisibleUnits(), getSelectedUnit()]);
  // Kunden und Mitarbeiter ohne Leitungsrechte gehören in Kundenportal bzw. App.
  // (Daten schützt ohnehin die Datenbank; das hier ist die Wegführung.)
  if (!mayEnter("management", user)) redirect(AREA_HOME[homeArea(user)]);
  return (
    <>
      <div className="flex items-center gap-4">
        <Link href="/dashboard" className="lg:hidden" aria-label="Zur Startseite">
          <BrandLogo brand={brandKeyFor(selected?.logo_key)} width={84} />
        </Link>
        <UnitSwitcher
          units={units.map((u) => ({ code: u.code, name: u.name }))}
          selected={selected?.code ?? null}
          allowAll={units.length > 1}
        />
      </div>
      <div className="flex items-center gap-1">
        <form action="/suche" role="search" className="relative hidden md:block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            name="q"
            type="search"
            placeholder="Suchen …"
            aria-label="Globale Suche"
            className="h-9 w-56 rounded-lg border border-border bg-surface pl-8 pr-3 text-sm text-text placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </form>
        <Link href="/suche" className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-text md:hidden" aria-label="Suche">
          <Search className="size-5" aria-hidden />
        </Link>
        <NotificationBell href="/benachrichtigungen" />
        <Link href="/app" className="hidden size-9 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-text sm:inline-flex" aria-label="Zur Mitarbeiter-App" title="Zur Mitarbeiter-App">
          <Smartphone className="size-5" aria-hidden />
        </Link>
        <ThemeToggle />
        <Link
          href="/profil"
          className="ml-1 flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-raised"
          aria-label={`Profil von ${user.displayName}`}
        >
          <span className="inline-flex size-8 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
            {user.initials || <UserRound className="size-4" aria-hidden />}
          </span>
          <span className="hidden text-text sm:inline">{user.displayName}</span>
        </Link>
        <form action={signOut}>
          <button
            type="submit"
            className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-text"
            aria-label="Abmelden"
            title="Abmelden"
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </form>
      </div>
    </>
  );
}
