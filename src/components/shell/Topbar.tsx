import Link from "next/link";
import { LogOut, UserRound } from "lucide-react";
import { signOut } from "@/app/actions/session";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { getCurrentUser } from "@/lib/auth";
import { brandKeyFor } from "@/lib/brand";
import { getSelectedUnit, getVisibleUnits } from "@/lib/units";
import { ThemeToggle } from "./ThemeToggle";
import { UnitSwitcher } from "./UnitSwitcher";

export async function TopbarContent() {
  const [user, units, selected] = await Promise.all([getCurrentUser(), getVisibleUnits(), getSelectedUnit()]);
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
