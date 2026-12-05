"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  ChevronLeft,
  BookOpenCheck,
  Eye,
  FileText,
  Handshake,
  Inbox,
  Layers,
  CalendarCheck,
  LayoutDashboard,
  Menu,
  Moon,
  PanelLeftOpen,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { LogoutButton } from "@/components/features/LogoutButton";
import { CaptureOverlay, openQuickCapture } from "@/components/features/planner/CaptureOverlay";
import { Tooltip } from "@/components/ui/tooltip";
import { brand } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { BrandMark } from "@/components/brand/BrandMark";

/** Grouped by what the person is doing; the first group needs no heading. */
const navigation = [
  {
    heading: null,
    items: [{ href: "/today", label: brand.modules.today, icon: CalendarCheck }],
  },
  {
    heading: "Find roles",
    items: [
      { href: "/dashboard", label: brand.modules.applications, icon: LayoutDashboard },
      { href: "/referrals", label: brand.modules.referrals, icon: Handshake },
      { href: "/watchlist", label: "Watchlist", icon: Eye },
    ],
  },
  {
    heading: "Get ready",
    items: [
      { href: "/prep", label: "OA Prep", icon: BookOpenCheck },
      { href: "/resumes", label: "Resumes", icon: FileText },
      { href: "/resume-blocks", label: "Resume blocks", icon: Layers },
    ],
  },
];

/** Phone bottom bar: the four most used places; everything else is under More. */
const phoneTabs = [
  { href: "/today", label: brand.modules.today, icon: CalendarCheck },
  { href: "/dashboard", label: brand.modules.applications, icon: LayoutDashboard },
  { href: "/prep", label: "OA Prep", icon: BookOpenCheck },
  { href: "/resumes", label: "Resumes", icon: FileText },
];

/** Sidebar labels are visible when expanded, so a tooltip only helps when collapsed to icons. */
function NavTip({
  enabled,
  label,
  children,
}: {
  enabled: boolean;
  label: string;
  children: React.ReactElement;
}) {
  return enabled ? <Tooltip label={label}>{children}</Tooltip> : children;
}

export function DashboardShell({
  children,
  changedCount,
}: {
  children: React.ReactNode;
  changedCount: number;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const syncPreferences = window.setTimeout(() => {
      const savedCollapsed = window.localStorage.getItem("sidebar-collapsed") === "true";
      const savedTheme = window.localStorage.getItem("theme");
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const nextDark = savedTheme ? savedTheme === "dark" : prefersDark;
      setCollapsed(savedCollapsed);
      setDark(nextDark);
      document.documentElement.classList.toggle("dark", nextDark);
    }, 0);

    return () => window.clearTimeout(syncPreferences);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

  function toggleTheme() {
    const nextDark = !dark;
    setDark(nextDark);
    window.localStorage.setItem("theme", nextDark ? "dark" : "light");
    document.documentElement.classList.toggle("dark", nextDark);
  }

  function toggleCollapsed() {
    const nextCollapsed = !collapsed;
    setCollapsed(nextCollapsed);
    window.localStorage.setItem("sidebar-collapsed", String(nextCollapsed));
  }

  const sidebar = (
    <>
      <div className="flex h-14 items-center border-b border-sidebar-border px-3">
        <Link href="/today" className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <BrandMark className="size-[18px]" />
          </span>
          <span
            className={cn(
              "truncate text-sm font-semibold tracking-tight",
              collapsed && "md:hidden",
            )}
          >
            {brand.productName}
          </span>
        </Link>
        <Tooltip label="Close navigation">
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:hidden"
          >
            <X className="size-4" />
          </button>
        </Tooltip>
      </div>

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-2" aria-label="Primary navigation">
        <NavTip enabled={collapsed} label="Quick capture (⌘K)">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              openQuickCapture();
            }}
            aria-label="Quick capture"
            aria-keyshortcuts="Meta+K Control+K"
            className={cn(
              "mb-1 flex h-9 shrink-0 items-center gap-2.5 rounded-md border border-input bg-card px-2.5 text-sm text-foreground transition-colors hover:bg-sidebar-accent",
              collapsed && "md:justify-center md:px-0",
            )}
          >
            <Inbox className="size-4 shrink-0" />
            <span className={cn("truncate", collapsed && "md:hidden")}>Quick capture</span>
            <kbd className={cn("ml-auto font-sans text-xs text-muted-foreground", collapsed && "md:hidden")}>⌘K</kbd>
          </button>
        </NavTip>
        {navigation.map((group) => (
          <div
            key={group.heading ?? "top"}
            role={group.heading ? "group" : undefined}
            aria-label={group.heading ?? undefined}
            className="flex flex-col gap-1"
          >
            {group.heading && (
              <p
                aria-hidden="true"
                className={cn(
                  "px-2.5 pt-3 text-xs text-muted-foreground",
                  collapsed && "md:mx-2 md:mt-2 md:h-0 md:overflow-hidden md:border-t md:border-sidebar-border md:p-0",
                )}
              >
                {group.heading}
              </p>
            )}
            {group.items.map((item) => {
          const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
          const Icon = item.icon;
          return (
            <NavTip key={item.href} enabled={collapsed} label={item.label}>
              <Link
              href={item.href}
              onClick={() => setMobileOpen(false)}
              aria-current={active ? "page" : undefined}
              aria-label={item.label}
              className={cn(
                "relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
                active
                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground",
                collapsed && "md:justify-center md:px-0"
              )}
              >
                <Icon className="size-4 shrink-0" />
                <span className={cn("truncate", collapsed && "md:hidden")}>{item.label}</span>
                {item.href === "/watchlist" && changedCount > 0 && (
                  <span
                    aria-label={`${changedCount} watchlist changes`}
                    className={cn(
                      "ml-auto size-1.5 rounded-full bg-warning",
                      collapsed && "md:absolute md:right-2 md:top-2"
                    )}
                  />
                )}
              </Link>
            </NavTip>
          );
            })}
          </div>
        ))}
      </nav>

      <div className="space-y-1 border-t border-sidebar-border p-2">
        <NavTip enabled={collapsed} label={brand.modules.settings}>
          <Link
            href="/settings"
            onClick={() => setMobileOpen(false)}
            aria-current={pathname.startsWith("/settings") ? "page" : undefined}
            aria-label={brand.modules.settings}
            className={cn(
              "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
              pathname.startsWith("/settings")
                ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              collapsed && "md:justify-center md:px-0"
            )}
          >
            <Settings className="size-4 shrink-0" />
            <span className={cn("truncate", collapsed && "md:hidden")}>{brand.modules.settings}</span>
          </Link>
        </NavTip>
        <NavTip enabled={collapsed} label={dark ? "Use light theme" : "Use dark theme"}>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? "Use light theme" : "Use dark theme"}
            className={cn(
              "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              collapsed && "md:justify-center md:px-0"
            )}
          >
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            <span className={cn(collapsed && "md:hidden")}>
              {dark ? "Light mode" : "Dark mode"}
            </span>
          </button>
        </NavTip>
        <LogoutButton collapsed={collapsed} />
        <NavTip enabled={collapsed} label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "hidden h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:flex",
              collapsed && "justify-center px-0"
            )}
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <ChevronLeft className="size-4" />}
            {!collapsed && <span>Collapse</span>}
          </button>
        </NavTip>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-foreground/40 md:hidden"
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-52 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform duration-[250ms] ease-[var(--ease-out)] md:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
          collapsed && "md:w-[68px]"
        )}
      >
        {sidebar}
      </aside>
      <div className={cn("min-w-0 transition-[padding] duration-200 md:pl-52", collapsed && "md:pl-[68px]")}>
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2.5 border-b border-border bg-background pl-4 pr-2 md:hidden print:hidden">
          <span className="flex size-7 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <BrandMark className="size-[18px]" />
          </span>
          <span className="flex-1 text-sm font-semibold">{brand.productName}</span>
          <Tooltip label="Quick capture">
            <button
              type="button"
              onClick={openQuickCapture}
              aria-label="Quick capture"
              className="flex size-11 items-center justify-center rounded-md text-foreground hover:bg-muted"
            >
              <Inbox className="size-5" />
            </button>
          </Tooltip>
        </header>
        <main className="min-h-screen bg-background pb-16 md:pb-0 print:pb-0">{children}</main>
        <nav
          aria-label="Phone navigation"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
        >
          {phoneTabs.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-14 flex-col items-center justify-center gap-1 text-[11px]",
                  active ? "font-semibold text-primary" : "text-muted-foreground",
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
                {label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={mobileOpen}
            className="relative flex h-14 flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground"
          >
            <Menu className="size-5" aria-hidden="true" />
            More
            {changedCount > 0 && (
              <span aria-label={`${changedCount} watchlist changes`} className="absolute right-[30%] top-2.5 size-1.5 rounded-full bg-warning" />
            )}
          </button>
        </nav>
        <CaptureOverlay />
      </div>
    </div>
  );
}
