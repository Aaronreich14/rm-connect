import type { Metadata } from "next";
import { ForgotForm } from "../AuthForm";

export const metadata: Metadata = { title: "Passwort zurücksetzen" };

export default function ForgotPasswordPage() {
  return <ForgotForm />;
}
