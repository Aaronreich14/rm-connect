import { BrandLogo } from "@/components/brand/BrandLogo";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 px-4 py-10">
      <BrandLogo width={280} priority />
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-sm sm:p-8">{children}</div>
      <p className="text-center text-xs text-muted">
        R&M CONNECT · Zugang nur für Mitarbeiter und berechtigte Kunden der R&M Unternehmensgruppe
      </p>
    </main>
  );
}
