import {
  BarChart3, Building2, CalendarDays, CalendarX, ClipboardCheck, Clock, Contact, FileSpreadsheet,
  FolderLock, FolderOpen, Home, User, KeyRound,
  LayoutDashboard, Network, Package, ScrollText, ShieldCheck, UserCog, Users, type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  "bar-chart-3": BarChart3,
  "building-2": Building2,
  "calendar-days": CalendarDays,
  "calendar-x": CalendarX,
  "clipboard-check": ClipboardCheck,
  contact: Contact,
  clock: Clock,
  "file-spreadsheet": FileSpreadsheet,
  "folder-lock": FolderLock,
  "folder-open": FolderOpen,
  home: Home,
  user: User,
  "key-round": KeyRound,
  "layout-dashboard": LayoutDashboard,
  network: Network,
  package: Package,
  "scroll-text": ScrollText,
  "shield-check": ShieldCheck,
  "user-cog": UserCog,
  users: Users,
};

export function NavIcon({ name, className = "size-4" }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? LayoutDashboard;
  return <Icon className={className} aria-hidden />;
}
