import type { Metadata } from "next";
import { Suspense } from "react";
import { NotificationList } from "@/components/notifications/NotificationList";

export const metadata: Metadata = { title: "Benachrichtigungen" };

export default function PortalNotificationsPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight text-text">Benachrichtigungen</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-raised" />}>
        <NotificationList basePath="/portal/benachrichtigungen" />
      </Suspense>
    </>
  );
}
