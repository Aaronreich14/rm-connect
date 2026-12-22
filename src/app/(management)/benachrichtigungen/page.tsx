import type { Metadata } from "next";
import { Suspense } from "react";
import { NotificationList } from "@/components/notifications/NotificationList";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Benachrichtigungen" };

export default function NotificationsPage() {
  return (
    <>
      <PageHeader title="Benachrichtigungen" />
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-raised" />}>
        <NotificationList basePath="/benachrichtigungen" />
      </Suspense>
    </>
  );
}
