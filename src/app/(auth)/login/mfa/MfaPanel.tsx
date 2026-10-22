"use client";

import { useActionState, useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Field, Input } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { startEnrollment, verifyMfa, type EnrollState, type VerifyState } from "./actions";

function CodeForm({ factorId, mode, next }: { factorId: string; mode: "verify" | "enroll"; next: string }) {
  const [state, action] = useActionState<VerifyState, FormData>(verifyMfa, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <input type="hidden" name="factorId" value={factorId} />
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="weiter" value={next} />
      <Field label="Code aus der Authenticator-App" htmlFor="code">
        <Input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          maxLength={7}
          required
          autoFocus
          className="tabular text-center text-lg tracking-[0.3em]"
        />
      </Field>
      <SubmitButton className="w-full">Bestätigen</SubmitButton>
    </form>
  );
}

export function MfaVerify({ factorId, next }: { factorId: string; next: string }) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold text-text">Zweiter Faktor</h1>
      <p className="text-sm text-muted">Öffne deine Authenticator-App und gib den aktuellen Code für R&M CONNECT ein.</p>
      <CodeForm factorId={factorId} mode="verify" next={next} />
    </div>
  );
}

export function MfaEnroll({ next }: { next: string }) {
  const [enrollment, setEnrollment] = useState<EnrollState | null>(null);

  useEffect(() => {
    startEnrollment().then(setEnrollment);
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold text-text">Zwei-Faktor-Anmeldung einrichten</h1>
      <p className="text-sm text-muted">
        Für deine Rolle ist ein zweiter Faktor vorgeschrieben. Scanne den Code mit einer Authenticator-App (zum Beispiel
        Microsoft Authenticator oder Google Authenticator) und gib danach den angezeigten Code ein.
      </p>
      {enrollment === null ? <div className="mx-auto size-48 animate-pulse rounded-lg bg-raised" aria-label="QR-Code wird erzeugt" /> : null}
      {enrollment && "error" in enrollment ? <Alert tone="danger">{enrollment.error}</Alert> : null}
      {enrollment && "factorId" in enrollment ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- QR-Code als Data-URI von Supabase */}
          <img src={enrollment.qr} alt="QR-Code für die Authenticator-App" className="mx-auto size-48 rounded-lg bg-white p-2" />
          <details className="text-sm text-muted">
            <summary className="cursor-pointer">Code kann nicht gescannt werden?</summary>
            <p className="mt-2 break-all font-mono text-xs text-text">{enrollment.secret}</p>
          </details>
          <CodeForm factorId={enrollment.factorId} mode="enroll" next={next} />
        </>
      ) : null}
    </div>
  );
}
