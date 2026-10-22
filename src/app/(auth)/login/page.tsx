import type { Metadata } from "next";
import { Suspense } from "react";
import { safeNext } from "@/lib/redirect";
import { LoginForm } from "../AuthForm";

export const metadata: Metadata = { title: "Anmelden" };

const NOTICES: Record<string, string> = {
  konto: "Für diese Anmeldung besteht kein Benutzerkonto in R&M CONNECT.",
  gesperrt: "Dieses Konto ist gesperrt oder deaktiviert.",
  link: "Der Link ist abgelaufen oder ungültig. Bitte fordere einen neuen an.",
};

async function LoginWithParams({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const fehler = typeof params.fehler === "string" ? params.fehler : undefined;
  return <LoginForm next={safeNext(params.weiter)} notice={fehler ? NOTICES[fehler] : undefined} />;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={<LoginForm next="/dashboard" />}>
      <LoginWithParams searchParams={searchParams} />
    </Suspense>
  );
}
