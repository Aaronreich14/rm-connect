import Image from "next/image";
import { BRAND_LOGOS, type BrandKey } from "@/lib/brand";

// Zeigt ein Original-Logo unverändert: festes Seitenverhältnis, kein Zuschnitt,
// keine Filter, immer auf weißer Fläche (die Dateien haben weißen Hintergrund,
// das gilt auch im Dunkelmodus). Die Optimierung von next/image ist bewusst
// abgeschaltet, damit die Originaldatei ausgeliefert wird.
export function BrandLogo({
  brand = "group",
  width,
  className = "",
  priority = false,
}: {
  brand?: BrandKey;
  width: number;
  className?: string;
  priority?: boolean;
}) {
  const logo = BRAND_LOGOS[brand];
  const height = Math.round((width * logo.height) / logo.width);
  return (
    <span className={`inline-flex rounded-lg bg-white ${className}`} style={{ width, height }}>
      <Image
        src={logo.src}
        alt={logo.alt}
        width={width}
        height={height}
        unoptimized
        priority={priority}
        style={{ width, height, objectFit: "contain" }}
      />
    </span>
  );
}
