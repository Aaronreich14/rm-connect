import type { Metadata } from "next";
import { NewPasswordForm } from "../AuthForm";

export const metadata: Metadata = { title: "Neues Passwort" };

export default function NewPasswordPage() {
  return <NewPasswordForm />;
}
