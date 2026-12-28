"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import {
  Bike,
  Bot,
  Boxes,
  CalendarDays,
  ChevronLeft,
  ClipboardList,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  PackagePlus,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Settings,
  ShieldAlert,
  Sparkles,
  UserRoundPlus,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { labels, roleLabel } from "@/lib/presentation";
import {
  mobilePrimaryTabsForRole,
  navigationGroupsForRole,
  primaryActionForRole,
  resolveActiveNavKey,
  sidebarLabels,
  workspaceTitleForRole,
  type NavKey,
} from "@/lib/sidebar-navigation";
import type { PublicUser } from "@/lib/validation/models";
import { requestJson } from "@/lib/client-api";
import { Brand } from "./brand";
import { OmniSearchTrigger } from "./omni-search";
import { PwaInstallPrompt } from "./pwa-install-prompt";
import { Button } from "./ui/button";
import { ToastProvider } from "./ui/toast";

const navigationIcons: Record<NavKey, LucideIcon> = {
  dashboard: LayoutDashboard,
  orders: PackagePlus,
  quotes: FileText,
  inventory: Boxes,
  ai: Bot,
  catalog: Sparkles,
  repairs: Wrench,
  standards: ClipboardList,
  faults: ShieldAlert,
  customers: Users,
  models: Bike,
  settings: Settings,
};

const displayBadgeCount = (count: number) => (count > 99 ? "99+" : count);

export type NavBadgeCounts = {
  orders: number;
  repairs: number;
  standards: number;
  quotes?: number;
};

type TooltipState = {
  label: string;
  detail?: string;
  top: number;
};

export function Shell({
  user,
  today,
  badgeCounts = { orders: 0, repairs: 0, standards: 0, quotes: 0 },
  children,
}: {
  user: PublicUser;
  today: string;
  badgeCounts?: NavBadgeCounts;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [navTarget, setNavTarget] = useState<{ key: NavKey; fromPath: string } | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const pathname = usePathname();
  const initialPathRef = useRef(pathname);
  const router = useRouter();
  const current = resolveActiveNavKey(pathname);
  const activeKey: NavKey = navTarget && navTarget.fromPath === pathname ? navTarget.key : current;
  const isAgent = user.role === "agent";
  const navigationGroups = navigationGroupsForRole(user.role);
  const workspaceTitle = workspaceTitleForRole(user.role);
  const primaryAction = primaryActionForRole(user.role);
  const mobileTabs = mobilePrimaryTabsForRole(user.role);
  const mobileDirectKeys = new Set<NavKey>([
    ...mobileTabs.leading.map((t) => t.key),
    ...mobileTabs.trailing.map((t) => t.key),
  ]);
  const isMoreActive = !mobileDirectKeys.has(activeKey);
  const isEditorScreen = pathname.endsWith("/new") || pathname.endsWith("/edit");

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        setCollapsed(window.localStorage.getItem("cortez.sidebar.collapsed") === "true");
      } catch {
        /* Storage can be unavailable. */
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    if (!next) setTooltip(null);
    try {
      window.localStorage.setItem("cortez.sidebar.collapsed", String(next));
    } catch {
      /* Keep the current session setting. */
    }
  }

  function showCompactTooltip(el: HTMLElement, label: string, detail?: string) {
    if (!collapsed) return;
    const rect = el.getBoundingClientRect();
    setTooltip({
      label,
      detail,
      top: rect.top + rect.height / 2,
    });
  }

  function hideCompactTooltip() {
    setTooltip(null);
  }

  // Pre-warm full dynamic payloads for all primary modules
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;

    const fullPrefetchOpt = {
      kind: "full" as NonNullable<Parameters<typeof router.prefetch>[1]>["kind"],
    };

    const priorityRoutes =
      user.role === "agent"
        ? ["/quotes", "/orders", "/catalog", "/dashboard", "/faults"]
        : ["/dashboard", "/repairs", "/customers", "/orders", "/quotes", "/inventory", "/standards", "/models", "/faults"];

    const timers: number[] = [];
    const bootTimer = window.setTimeout(() => {
      const schedule =
        typeof window.requestIdleCallback === "function"
          ? window.requestIdleCallback.bind(window)
          : (cb: () => void) => window.setTimeout(cb, 1);

      schedule(() => {
        priorityRoutes.forEach((href, idx) => {
          if (initialPathRef.current === href) return;
          const t = window.setTimeout(() => {
            router.prefetch(href, fullPrefetchOpt);
          }, idx * 55);
          timers.push(t);
        });
      });
    }, 120);

    return () => {
      window.clearTimeout(bootTimer);
      for (const t of timers) window.clearTimeout(t);
    };
  }, [user.role, router]);

  async function signOut() {
    const event = new Event("cortez:leave", { cancelable: true });
    if (!window.dispatchEvent(event)) return;
    setSigningOut(true);
    setError("");
    try {
      await requestJson("/api/auth/logout", "POST");
      window.location.replace(new URL("/login", window.location.href));
    } catch (caught) {
      setError((caught as Error).message);
      setSigningOut(false);
    }
  }

  const fullPrefetch = (href: string) =>
    router.prefetch(href, {
      kind: "full" as NonNullable<Parameters<typeof router.prefetch>[1]>["kind"],
    });

  function badgeForKey(key: NavKey): { count: number; tone: "red" | "amber" | "blue"; description: string } | null {
    if (key === "orders" && badgeCounts.orders > 0) {
      return {
        count: badgeCounts.orders,
        tone: isAgent ? "blue" : "red",
        description: isAgent
          ? `${badgeCounts.orders} הזמנות פעילות`
          : `${badgeCounts.orders} הזמנות חדשות לטיפול`,
      };
    }
    if (key === "repairs" && !isAgent && badgeCounts.repairs > 0) {
      return {
        count: badgeCounts.repairs,
        tone: "blue",
        description: `${badgeCounts.repairs} תיקונים פתוחים`,
      };
    }
    if (key === "standards" && !isAgent && badgeCounts.standards > 0) {
      return {
        count: badgeCounts.standards,
        tone: "amber",
        description: `${badgeCounts.standards} תיקי תקינה בעיכוב`,
      };
    }
    if (key === "quotes" && (badgeCounts.quotes ?? 0) > 0) {
      return {
        count: badgeCounts.quotes ?? 0,
        tone: "blue",
        description: isAgent
          ? `${badgeCounts.quotes} הצעות ממתינות לאישור`
          : `${badgeCounts.quotes} הצעות במעקב`,
      };
    }
    return null;
  }

  function sideContent(inDrawer: boolean) {
    const compact = !inDrawer && collapsed;
    return (
      <>
        {/* ZONE 1: Brand, Workspace Name & Single Primary Action */}
        <div className={compact ? "sidebar-top is-compact" : "sidebar-top"}>
          <div className={compact ? "sidebar-brand is-compact" : "sidebar-brand"}>
            <Link
              className="side-brand-link"
              href="/dashboard"
              prefetch={true}
              aria-label={`קורטז · ${workspaceTitle}`}
              onMouseEnter={(e) => compact && showCompactTooltip(e.currentTarget, "קורטז", workspaceTitle)}
              onMouseLeave={hideCompactTooltip}
              onFocus={(e) => compact && showCompactTooltip(e.currentTarget, "קורטז", workspaceTitle)}
              onBlur={hideCompactTooltip}
              onClick={(event) => {
                if (!event.defaultPrevented) {
                  setNavTarget({ key: "dashboard", fromPath: pathname });
                  setDrawer(false);
                }
              }}
            >
              <span className="side-brand-mark">
                <Brand compact={compact} />
              </span>
              {!compact && <span className="side-brand-caption">{workspaceTitle}</span>}
            </Link>
            {inDrawer && (
              <Dialog.Close asChild>
                <Button className="side-drawer-close" size="icon" variant="ghost" aria-label="סגירת תפריט">
                  <X size={18} />
                </Button>
              </Dialog.Close>
            )}
          </div>

          <Link
            href={primaryAction.href}
            className="side-create"
            aria-label={primaryAction.label}
            onMouseEnter={(e) => compact && showCompactTooltip(e.currentTarget, primaryAction.label)}
            onMouseLeave={hideCompactTooltip}
            onFocus={(e) => compact && showCompactTooltip(e.currentTarget, primaryAction.label)}
            onBlur={hideCompactTooltip}
            onClick={() => {
              setNavTarget({ key: primaryAction.key, fromPath: pathname });
              setDrawer(false);
            }}
          >
            <Plus size={19} strokeWidth={2.4} aria-hidden />
            <span className={compact ? "sr-only" : "side-create-label"}>{primaryAction.label}</span>
            {!compact && <ChevronLeft className="side-create-arrow" size={16} aria-hidden />}
          </Link>
        </div>

        {/* ZONE 2: Unified Role-Oriented Navigation */}
        <nav className="side-nav" aria-label="ניווט ראשי">
          {navigationGroups.map((group) => (
            <div className="side-nav-group" role="group" aria-label={group.groupLabel} key={group.groupLabel}>
              {!compact && (
                <span className="side-nav-group-label" aria-hidden="true">
                  {group.groupLabel}
                </span>
              )}
              {group.items.map((key) => {
                const Icon = navigationIcons[key];
                const href = "/" + key;
                const badge = badgeForKey(key);
                const badgeId = `nav-badge-${inDrawer ? "drawer" : "desktop"}-${key}`;
                const isActive = activeKey === key;
                return (
                  <Link
                    href={href}
                    key={key}
                    prefetch={true}
                    aria-label={labels[key]}
                    aria-describedby={badge ? badgeId : undefined}
                    onPointerEnter={() => fullPrefetch(href)}
                    onTouchStart={() => fullPrefetch(href)}
                    onMouseEnter={(e) => compact && showCompactTooltip(e.currentTarget, sidebarLabels[key], badge?.description)}
                    onMouseLeave={hideCompactTooltip}
                    onFocus={(e) => compact && showCompactTooltip(e.currentTarget, sidebarLabels[key], badge?.description)}
                    onBlur={hideCompactTooltip}
                    onClick={(event) => {
                      if (!event.defaultPrevented) {
                        setNavTarget({ key, fromPath: pathname });
                        setDrawer(false);
                      }
                    }}
                    aria-current={isActive ? "page" : undefined}
                  >
                    <span className="side-nav-icon" aria-hidden>
                      <Icon size={19} strokeWidth={isActive ? 2.15 : 1.8} />
                    </span>
                    <span className={compact ? "sr-only" : "side-nav-label"}>{sidebarLabels[key]}</span>
                    {badge && !compact && (
                      <span
                        className={`side-nav-badge is-${badge.tone}`}
                        aria-hidden="true"
                        title={badge.description}
                      >
                        {displayBadgeCount(badge.count)}
                      </span>
                    )}
                    {badge && compact && (
                      <span className={`side-nav-alert is-${badge.tone}`} aria-hidden="true" />
                    )}
                    {badge && (
                      <span id={badgeId} className="sr-only">
                        {badge.description}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* ZONE 3: Settings, Profile & Sign Out */}
        <div className="side-footer">
          <Link
            className="side-settings"
            href="/settings"
            prefetch={false}
            aria-label="הגדרות"
            aria-current={activeKey === "settings" ? "page" : undefined}
            onPointerEnter={() => fullPrefetch("/settings")}
            onTouchStart={() => fullPrefetch("/settings")}
            onMouseEnter={(e) => compact && showCompactTooltip(e.currentTarget, "הגדרות")}
            onMouseLeave={hideCompactTooltip}
            onFocus={(e) => compact && showCompactTooltip(e.currentTarget, "הגדרות")}
            onBlur={hideCompactTooltip}
            onClick={(event) => {
              if (!event.defaultPrevented) {
                setNavTarget({ key: "settings", fromPath: pathname });
                setDrawer(false);
              }
            }}
          >
            <span className="side-nav-icon" aria-hidden>
              <Settings size={19} strokeWidth={activeKey === "settings" ? 2.15 : 1.8} />
            </span>
            <span className={compact ? "sr-only" : "side-nav-label"}>הגדרות</span>
          </Link>

          <div className={compact ? "side-account is-compact" : "side-account"}>
            <div className="profile" title={compact ? `${user.name} · ${roleLabel[user.role]}` : undefined}>
              <span className="avatar" aria-hidden>
                {Array.from(user.name.trim())[0]?.toLocaleUpperCase()}
              </span>
              <span className={compact ? "sr-only" : "profile-text"}>
                <strong>{user.name}</strong>
                <small>{roleLabel[user.role]}</small>
              </span>
            </div>
            <Button
              className="signout"
              onClick={signOut}
              disabled={signingOut}
              size={compact ? "icon" : "sm"}
              variant="ghost"
              aria-label={signingOut ? "מתנתק…" : "התנתקות"}
              onMouseEnter={(e) => compact && showCompactTooltip(e.currentTarget, "התנתקות")}
              onMouseLeave={hideCompactTooltip}
              onFocus={(e) => compact && showCompactTooltip(e.currentTarget, "התנתקות")}
              onBlur={hideCompactTooltip}
            >
              <LogOut size={18} aria-hidden />
              {!compact && <span>{signingOut ? "מתנתק…" : "התנתקות"}</span>}
            </Button>
          </div>

          {error && (
            <p className="side-error" role="alert">
              {error} <button onClick={() => router.refresh()}>רענון</button>
            </p>
          )}
        </div>
      </>
    );
  }

  const quickCreateActions = isAgent
    ? [
        {
          label: "הצעת מחיר חדשה",
          desc: "הפקת הצעה ממותגת ושליחה בוואטסאפ",
          href: "/quotes?new=1",
          icon: FileText,
          tone: "red",
        },
        {
          label: "הזמנה חדשה",
          desc: "פתיחת הזמנת סוכן מהירה ושליחה למורן",
          href: "/orders?new=1",
          icon: PackagePlus,
          tone: "blue",
        },
        {
          label: "מדריך תקלות חדש",
          desc: "תיעוד פתיחת הגבלה או תקלה נפוצה",
          href: "/faults/new",
          icon: ShieldAlert,
          tone: "amber",
        },
      ]
    : [
        {
          label: "פתיחת תיקון",
          desc: "קליטת כלי לתיקון עם לקוח ותמונות",
          href: "/repairs/new",
          icon: Wrench,
          tone: "red",
        },
        {
          label: "הזמנה חדשה",
          desc: "יצירת הזמנה חדשה במערכת",
          href: "/orders?new=1",
          icon: PackagePlus,
          tone: "blue",
        },
        {
          label: "הצעת מחיר חדשה",
          desc: "הפקת הצעת מחיר ממותגת ושליחה בוואטסאפ",
          href: "/quotes?new=1",
          icon: FileText,
          tone: "green",
        },
        {
          label: "פריט חדש במלאי",
          desc: "הוספת פריט עם מחיר עלות, כמות ותמונה",
          href: "/inventory/new",
          icon: Boxes,
          tone: "green",
        },
        {
          label: "לקוח חדש",
          desc: "הוספת חנות או לקוח פרטי למאגר",
          href: "/customers/new",
          icon: UserRoundPlus,
          tone: "amber",
        },
        {
          label: "תיק מכון תקנים",
          desc: "פתיחת תיק תקינה חדש עם רשימת משימות",
          href: "/standards/new",
          icon: ClipboardList,
          tone: "blue",
        },
      ];

  function renderMobileTab(tab: (typeof mobileTabs.leading)[number]) {
    const Icon = navigationIcons[tab.key];
    const badge = badgeForKey(tab.key);
    return (
      <Link
        key={tab.key}
        href={tab.href}
        prefetch={true}
        aria-label={`ניווט תחתון: ${tab.ariaBase}${badge ? `, ${badge.description}` : ""}`}
        aria-current={activeKey === tab.key ? "page" : undefined}
        className={"mobile-tab-item" + (activeKey === tab.key ? " is-active" : "")}
        onClick={() => setNavTarget({ key: tab.key, fromPath: pathname })}
      >
        <span className="mobile-tab-icon-wrap">
          <Icon size={20} aria-hidden />
          {badge && (
            <span className={`mobile-tab-badge is-${badge.tone}`} aria-hidden="true">
              {displayBadgeCount(badge.count)}
            </span>
          )}
        </span>
        <span>{tab.shortLabel}</span>
      </Link>
    );
  }

  return (
    <ToastProvider>
      <div className={"app-shell" + (collapsed ? " is-collapsed" : "") + (isEditorScreen ? " is-editor-screen" : "")}>
        <aside className="sidebar" aria-label="סרגל ניווט ראשי">
          {sideContent(false)}
        </aside>

        {collapsed && tooltip && (
          <div
            className="side-floating-tooltip"
            role="tooltip"
            style={{ top: `${tooltip.top}px` }}
          >
            <strong>{tooltip.label}</strong>
            {tooltip.detail && <small>{tooltip.detail}</small>}
          </div>
        )}

        <Dialog.Root open={drawer} onOpenChange={setDrawer}>
          <Dialog.Portal>
            <Dialog.Overlay className="dialog-overlay" />
            <Dialog.Content className="sidebar sidebar-mobile" dir="rtl">
              <Dialog.Title className="sr-only">תפריט ניווט</Dialog.Title>
              <Dialog.Description className="sr-only">ניווט בין מסכי המערכת</Dialog.Description>
              {sideContent(true)}
            </Dialog.Content>
          </Dialog.Portal>

          <div className="workspace">
            <header className="topbar">
              <div className="topbar-start">
                <Dialog.Trigger asChild>
                  <Button
                    className="mobile-menu"
                    size="icon"
                    variant="ghost"
                    aria-label="פתיחת תפריט"
                  >
                    <Menu size={22} />
                  </Button>
                </Dialog.Trigger>
                <Button
                  className="collapse-menu"
                  size="icon"
                  variant="ghost"
                  onClick={toggleCollapsed}
                  aria-label={collapsed ? "הרחבת סרגל ניווט" : "כיווץ סרגל ניווט"}
                  aria-expanded={!collapsed}
                >
                  {collapsed ? <PanelRightOpen size={19} /> : <PanelRightClose size={19} />}
                </Button>
                <span className="topbar-title">{labels[activeKey]}</span>
                {user.role === "agent" && (
                  <span className="status status-blue topbar-role-pill">
                    ממשק סוכן · קטלוג והצעות מחיר
                  </span>
                )}
              </div>

              <div className="topbar-end">
                <OmniSearchTrigger userRole={user.role} />
                <span className="top-date">
                  <CalendarDays size={16} aria-hidden />
                  {today}
                </span>
              </div>
            </header>
            <PwaInstallPrompt />
            <main id="main" className="main-content">
              {children}
            </main>
          </div>
        </Dialog.Root>

        {!isEditorScreen && (
          <nav className="mobile-bottom-nav no-print" aria-label="ניווט מהיר בנייד">
            {mobileTabs.leading.map(renderMobileTab)}

            <button
              type="button"
              className="mobile-tab-fab"
              aria-label="פתיחת יצירה מהירה"
              onClick={() => setQuickOpen(true)}
            >
              <span className="mobile-tab-fab-circle" aria-hidden>
                <Plus size={22} strokeWidth={2.5} />
              </span>
              <span>חדש</span>
            </button>

            {mobileTabs.trailing.map(renderMobileTab)}

            <button
              type="button"
              className={"mobile-tab-item" + (isMoreActive || drawer ? " is-active" : "")}
              aria-label="ניווט תחתון: עוד מודולים"
              aria-expanded={drawer}
              aria-haspopup="dialog"
              onClick={() => setDrawer(true)}
            >
              <span className="mobile-tab-icon-wrap">
                <Menu size={20} aria-hidden />
              </span>
              <span>עוד</span>
            </button>
          </nav>
        )}

        <Dialog.Root open={quickOpen} onOpenChange={setQuickOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="dialog-overlay" />
            <Dialog.Content className="quick-create-sheet" dir="rtl">
              <div className="dialog-heading">
                <Dialog.Title asChild>
                  <h2>פעולה מהירה</h2>
                </Dialog.Title>
                <Dialog.Close asChild>
                  <Button size="icon" variant="ghost" aria-label="סגירת פעולה מהירה">
                    <X size={20} />
                  </Button>
                </Dialog.Close>
              </div>
              <Dialog.Description className="muted">
                בחרו מה תרצו לפתוח עכשיו בלחיצה אחת:
              </Dialog.Description>
              <div className="quick-sheet-grid">
                {quickCreateActions.map(({ label, desc, href, icon: Icon, tone }) => (
                  <Link
                    key={href}
                    href={href}
                    prefetch={true}
                    className="quick-sheet-card"
                    onClick={() => setQuickOpen(false)}
                  >
                    <span className={`quick-sheet-icon tone-${tone}`} aria-hidden>
                      <Icon size={21} />
                    </span>
                    <span className="quick-sheet-copy">
                      <strong>{label}</strong>
                      <small>{desc}</small>
                    </span>
                  </Link>
                ))}
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
    </ToastProvider>
  );
}
