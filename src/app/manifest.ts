import type { MetadataRoute } from "next";

// Installierbare Mitarbeiter-App (PWA). Start in der App; Leitungen wechseln
// von dort ins Managementportal.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "R&M CONNECT",
    short_name: "R&M CONNECT",
    description: "Mitarbeiter-App der R&M Unternehmensgruppe",
    lang: "de",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#01204E",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
