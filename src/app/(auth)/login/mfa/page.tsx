import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { safeNext } from "@/lib/redirect";
import { createClient } from "@/lib/supabase/server";
import { MfaEnroll, MfaVerify } from "./MfaPanel";

export const metadata: Metadata = { title: "Zweiter Faktor" };

async function MfaStep({ searchParams }: { searchParams: PageProps<"/login/mfa">["searchParams"] }) {
  const next = safeNext((await searchParams).weiter);
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/login");

  const { data: factors } = await supabase.auth.mfa.listFactors();
  const verified = factors?.totp?.find((f) => f.status === "verified");
  return verified ? <MfaVerify factorId={verified.id} next={next} /> : <MfaEnroll next={next} />;
}

export default function MfaPage({ searchParams }: PageProps<"/login/mfa">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-lg bg-raised" />}>
      <MfaStep searchParams={searchParams} />
    </Suspense>
  );
}
