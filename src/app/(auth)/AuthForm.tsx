"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Field, Input } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { requestPasswordReset, setNewPassword, signIn, type FormState } from "./actions";

export function LoginForm({ next, notice }: { next: string; notice?: string }) {
  const [state, action] = useActionState<FormState, FormData>(signIn, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold text-text">Anmelden</h1>
      {notice ? <Alert tone="warning">{notice}</Alert> : null}
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <input type="hidden" name="weiter" value={next} />
      <Field label="E-Mail-Adresse" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus />
      </Field>
      <Field label="Passwort" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <SubmitButton pendingText="Anmeldung läuft …" className="mt-2 w-full">
        Anmelden
      </SubmitButton>
      <Link href="/passwort-vergessen" className="text-center text-sm text-primary hover:underline">
        Passwort vergessen?
      </Link>
    </form>
  );
}

export function ForgotForm() {
  const [state, action] = useActionState<FormState, FormData>(requestPasswordReset, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold text-text">Passwort zurücksetzen</h1>
      <p className="text-sm text-muted">Wir senden dir einen Link, mit dem du ein neues Passwort festlegst.</p>
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      {state?.message ? <Alert tone="success">{state.message}</Alert> : null}
      <Field label="E-Mail-Adresse" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus />
      </Field>
      <SubmitButton className="mt-2 w-full">Link anfordern</SubmitButton>
      <Link href="/login" className="text-center text-sm text-primary hover:underline">
        Zurück zur Anmeldung
      </Link>
    </form>
  );
}

export function NewPasswordForm() {
  const [state, action] = useActionState<FormState, FormData>(setNewPassword, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold text-text">Neues Passwort festlegen</h1>
      <p className="text-sm text-muted">Mindestens 12 Zeichen. Am besten ein Satz, den du dir gut merken kannst.</p>
      {state?.error ? <Alert tone="danger">{state.error}</Alert> : null}
      <Field label="Neues Passwort" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required autoFocus />
      </Field>
      <Field label="Passwort wiederholen" htmlFor="confirm">
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={12} required />
      </Field>
      <SubmitButton className="mt-2 w-full">Passwort speichern</SubmitButton>
    </form>
  );
}
