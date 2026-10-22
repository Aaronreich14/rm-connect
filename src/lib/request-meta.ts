import "server-only";
import { headers } from "next/headers";

/** IP und User-Agent für das Sicherheitsprotokoll. */
export async function requestMeta() {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || h.get("x-real-ip") || null;
  return { ip: ip && /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null, userAgent: h.get("user-agent")?.slice(0, 300) ?? null };
}
