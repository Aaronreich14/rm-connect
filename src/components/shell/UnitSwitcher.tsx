"use client";

import { usePathname } from "next/navigation";
import { useRef } from "react";
import { selectUnit } from "@/app/actions/session";

export function UnitSwitcher({
  units,
  selected,
  allowAll,
}: {
  units: { code: string; name: string }[];
  selected: string | null;
  allowAll: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const pathname = usePathname();
  if (units.length === 0) return null;
  return (
    <form ref={formRef} action={selectUnit}>
      <input type="hidden" name="back" value={pathname} />
      <label htmlFor="unit-switch" className="sr-only">
        Geschäftsbereich
      </label>
      <select
        id="unit-switch"
        name="unit"
        defaultValue={selected ?? "all"}
        onChange={() => formRef.current?.requestSubmit()}
        className="h-9 rounded-lg border border-border bg-surface px-3 pr-8 text-sm font-medium text-text"
      >
        {allowAll ? <option value="all">Alle Bereiche</option> : null}
        {units.map((u) => (
          <option key={u.code} value={u.code}>
            {u.name}
          </option>
        ))}
      </select>
    </form>
  );
}
