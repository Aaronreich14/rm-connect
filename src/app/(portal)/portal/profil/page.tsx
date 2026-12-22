import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileCard } from "@/components/areas/ProfileCard";
import { Alert } from "@/components/ui/Alert";
import { getCurrentUser } from "@/lib/auth";
import { flashFrom } from "@/lib/flash";

export const metadata: Metadata = { title: "Profil" };

async function Profile({ searchParams }: { searchParams: PageProps<"/portal/profil">["searchParams"] }) {
  const [user, flash] = await Promise.all([getCurrentUser(), flashFrom(searchParams)]);
  return (
    <div className="flex flex-col gap-4">
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
      <ProfileCard user={user} backPath="/portal/profil" />
    </div>
  );
}

export default function PortalProfilePage({ searchParams }: PageProps<"/portal/profil">) {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight text-text">Profil</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-raised" />}>
        <Profile searchParams={searchParams} />
      </Suspense>
    </>
  );
}
