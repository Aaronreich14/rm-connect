import Link from "next/link";
import type { ReactNode } from "react";
import { PlannedBadge } from "./Badge";

export function KpiCard({
  label,
  value,
  hint,
  href,
  icon,
  planned = false,
}: {
  label: string;
  value: number | string | null;
  hint?: string;
  href?: string;
  icon?: ReactNode;
  planned?: boolean;
}) {
  const body = (
    <div className="flex h-full flex-col gap-3 rounded-xl border border-border bg-surface p-5 transition-colors duration-150 hover:border-primary/40">
      <div className="flex items-center justify-between gap-2 text-sm text-muted">
        <span className="flex items-center gap-2">
          {icon}
          {label}
        </span>
        {planned ? <PlannedBadge /> : null}
      </div>
      <div className="tabular text-3xl font-semibold text-text">{planned ? "–" : (value ?? "–")}</div>
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
  return href && !planned ? <Link href={href}>{body}</Link> : body;
}
