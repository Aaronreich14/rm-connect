import Link from "next/link";
import { Suspense } from "react";
import { ChevronRight, ClipboardCheck, MessageSquareWarning, Phone } from "lucide-react";
import { PlannedBadge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { getCurrentUser } from "@/lib/auth";
import { getSelectedUnit } from "@/lib/units";

async function Overview() {
  const [user, unit] = await Promise.all([getCurrentUser(), getSelectedUnit()]);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-text">Willkommen, {user.displayName}</h1>
        <p className="mt-1 text-sm text-muted">
          {unit ? `Ihr Zugang zu ${unit.name}.` : "Ihr Zugang zur R&M Unternehmensgruppe."} Hier finden Sie künftig
          Leistungsnachweise, Reklamationen und Dokumente zu Ihren Objekten.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {[
          { href: "/portal/in-vorbereitung/portal-nachweise", title: "Leistungsnachweise", text: "Nachweise der erbrachten Leistungen abrufen.", icon: ClipboardCheck },
          { href: "/portal/in-vorbereitung/portal-reklamationen", title: "Reklamation melden", text: "Mängel mit Foto melden und den Stand verfolgen.", icon: MessageSquareWarning },
        ].map(({ href, title, text, icon: Icon }) => (
          <Link key={href} href={href} className="group">
            <Card className="flex h-full items-start gap-4 p-5 group-hover:bg-raised">
              <Icon className="size-6 shrink-0 text-primary" aria-hidden />
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2 font-medium text-text">{title} <PlannedBadge /></div>
                <p className="mt-1 text-sm text-muted">{text}</p>
              </div>
              <ChevronRight className="size-4 text-muted" aria-hidden />
            </Card>
          </Link>
        ))}
      </div>
      <Card>
        <CardHeader title="Ihr Ansprechpartner" action={<PlannedBadge />} />
        <div className="flex items-center gap-3 p-5 text-sm text-muted">
          <Phone className="size-5 shrink-0" aria-hidden />
          Ihre Objektleitung mit Telefon und E-Mail erscheint hier, sobald die Kundenverwaltung (Phase 4) eingerichtet ist.
        </div>
      </Card>
    </div>
  );
}

export default function PortalHomePage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <Overview />
    </Suspense>
  );
}
