import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { AREA_HOME, homeArea } from "@/lib/home";

async function GoHome(): Promise<null> {
  const user = await getCurrentUser();
  redirect(AREA_HOME[homeArea(user)]);
}

// Startseite: je nach Konto ins Managementportal, die Mitarbeiter-App oder das Kundenportal.
export default function Home() {
  return (
    <Suspense fallback={null}>
      <GoHome />
    </Suspense>
  );
}
