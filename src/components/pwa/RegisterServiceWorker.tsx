"use client";

import { useEffect } from "react";

/** Registriert den Service Worker der Mitarbeiter-App (nur im Produktivbetrieb). */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
  }, []);
  return null;
}
