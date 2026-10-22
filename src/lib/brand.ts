// Original-Logos der R&M Unternehmensgruppe. Die Dateien werden unverändert
// ausgeliefert; brand.test.ts prüft bei jedem Testlauf die SHA-256-Prüfsummen.
// Für Brandschutzservice, Schlüsseldienste und Kfz Gutachten Zentrum liegen
// noch keine eigenen Logos vor, dort wird das Gruppenlogo verwendet.

export type BrandKey = "group" | "gd";

export const BRAND_LOGOS: Record<
  BrandKey,
  { src: string; width: number; height: number; alt: string; sha256: string }
> = {
  group: {
    src: "/brand/original/rm-unternehmensgruppe.jpeg",
    width: 1289,
    height: 851,
    alt: "R&M Unternehmensgruppe",
    sha256: "93aa3c57ade8963db13d29359d4adc1d05fecdf9fb84751fb4aba1aa8fe153a3",
  },
  gd: {
    src: "/brand/original/rm-gebaeudedienste.jpeg",
    width: 1543,
    height: 1019,
    alt: "R&M Gebäudedienste",
    sha256: "d2b6718473aa30cfd86772eb0cba4725e31018ac0c30fdfa67c3a6d3957fb5b8",
  },
};

export function brandKeyFor(logoKey: string | null | undefined): BrandKey {
  return logoKey === "gd" ? "gd" : "group";
}
