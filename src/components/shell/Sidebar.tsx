import { getCurrentUser } from "@/lib/auth";
import { NAVIGATION } from "@/lib/navigation";
import { canAnywhere } from "@/lib/permissions";
import { NavIcon } from "./NavIcon";
import { NavLink } from "./NavLink";

// Hauptnavigation: zeigt nur Menüpunkte, für die der Nutzer ein Recht hat.
export async function SidebarNav() {
  const user = await getCurrentUser();
  const groups = NAVIGATION.map((g) => ({
    ...g,
    items: g.items.filter((i) => canAnywhere(user.permissions, i.module, i.action)),
  })).filter((g) => g.items.length > 0);

  return (
    <nav aria-label="Hauptnavigation" className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.label}>
          <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{group.label}</p>
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => (
              <li key={item.href}>
                <NavLink href={item.href}>
                  <NavIcon name={item.icon} />
                  <span className="flex-1">{item.label}</span>
                  {item.planned ? (
                    <span className="rounded bg-warning-soft px-1.5 text-[10px] font-medium text-warning" title={`Folgt in ${item.planned}`}>
                      {item.planned.replace("Phase ", "P")}
                    </span>
                  ) : null}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
