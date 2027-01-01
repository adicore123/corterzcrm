"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BellOff,
  Check,
  Clock,
  MapPin,
  MessageCircle,
  Pause,
  Phone,
  Play,
  Radio,
  RefreshCw,
  Search,
  Truck,
  Volume2,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { requestJson } from "@/lib/client-api";
import type { Order, OrderStatus } from "@/lib/orders/schema";
import { buildMoranOrderWhatsappUrl } from "@/lib/orders/whatsapp";
import { formatDate, phoneHref } from "@/lib/presentation";

const POLL_INTERVAL_MS = 5000;

const COLUMNS: Array<{
  status: OrderStatus;
  title: string;
  accent: string;
  nextStatus?: OrderStatus;
  nextLabel?: string;
}> = [
  {
    status: "חדשה",
    title: "חדשות ממתינות",
    accent: "border-t-4 border-t-sky-500",
    nextStatus: "בטיפול",
    nextLabel: "התחל טיפול",
  },
  {
    status: "בטיפול",
    title: "בטיפול / הכנה",
    accent: "border-t-4 border-t-amber-500",
    nextStatus: "מוכנה לאיסוף/משלוח",
    nextLabel: "סמן מוכנה",
  },
  {
    status: "מוכנה לאיסוף/משלוח",
    title: "מוכנה לאיסוף / משלוח",
    accent: "border-t-4 border-t-indigo-500",
    nextStatus: "סופקה",
    nextLabel: "סמן כסופקה",
  },
  {
    status: "סופקה",
    title: "סופקו",
    accent: "border-t-4 border-t-emerald-500",
  },
];

function formatShekels(agorot: number): string {
  const isWhole = agorot % 100 === 0;
  return new Intl.NumberFormat("he-IL", {
    style: "currency",
    currency: "ILS",
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(agorot / 100);
}

function playNewOrderChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // ignore autoplay restriction before user interaction
  }
}

function isSameLocalDay(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function LiveOrdersBoard({
  initialOrders,
  moranPhone,
  pickupAddress,
}: {
  initialOrders: Order[];
  moranPhone: string;
  pickupAddress: string;
}) {
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string>(() =>
    new Date().toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  );
  const [syncError, setSyncError] = useState("");
  const [newOrderBanner, setNewOrderBanner] = useState<Order | null>(null);
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(() => new Set());
  const [busyOrderId, setBusyOrderId] = useState("");
  const [search, setSearch] = useState("");
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [showDelivered, setShowDelivered] = useState(true);

  const knownIdsRef = useRef<Set<string>>(new Set(initialOrders.map((o) => o.id)));

  const refreshOrders = useCallback(async () => {
    setSyncing(true);
    try {
      const response = await fetch("/api/orders?live=1", { cache: "no-store" });
      if (!response.ok) {
        setSyncError("שגיאה בסנכרון ההזמנות. מנסה שוב אוטומטית…");
        return;
      }
      const data = (await response.json()) as { orders: Order[] };
      const incoming = data.orders ?? [];

      const brandNew = incoming.filter((o) => !knownIdsRef.current.has(o.id));
      if (brandNew.length > 0) {
        for (const o of brandNew) knownIdsRef.current.add(o.id);
        setNewOrderBanner(brandNew[0]);
        setHighlightedIds((prev) => {
          const next = new Set(prev);
          for (const o of brandNew) next.add(o.id);
          return next;
        });
        if (soundEnabled) {
          playNewOrderChime();
        }
        window.setTimeout(() => {
          setHighlightedIds((prev) => {
            const next = new Set(prev);
            for (const o of brandNew) next.delete(o.id);
            return next;
          });
        }, 12_000);
      }

      setOrders(incoming);
      setSyncError("");
      setLastUpdated(
        new Date().toLocaleTimeString("he-IL", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
      );
    } catch {
      setSyncError("אין תקשורת זמנית מול השרת. מנסה שוב…");
    } finally {
      setSyncing(false);
    }
  }, [soundEnabled]);

  useEffect(() => {
    if (!liveEnabled) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshOrders();
      }
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [liveEnabled, refreshOrders]);

  async function advanceOrderStatus(order: Order, nextStatus: OrderStatus) {
    if (busyOrderId) return;
    setBusyOrderId(order.id);
    setSyncError("");
    try {
      const updated = await requestJson<Order>(`/api/orders/${order.id}`, "PATCH", {
        status: nextStatus,
      });
      setOrders((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (err) {
      setSyncError((err as Error).message);
    } finally {
      setBusyOrderId("");
    }
  }

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("he");
    return orders.filter((o) => {
      if (o.status === "בוטלה") return false;
      if (urgentOnly && o.priority !== "urgent") return false;
      if (!q) return true;
      return (
        o.number.toLocaleLowerCase("he").includes(q) ||
        o.createdByName.toLocaleLowerCase("he").includes(q) ||
        o.customerName.toLocaleLowerCase("he").includes(q) ||
        (o.storeName ?? "").toLocaleLowerCase("he").includes(q) ||
        o.items.some((i) => i.modelName.toLocaleLowerCase("he").includes(q))
      );
    });
  }, [orders, search, urgentOnly]);

  const kpis = useMemo(() => {
    const active = orders.filter((o) => o.status !== "בוטלה");
    return {
      newCount: active.filter((o) => o.status === "חדשה").length,
      inProgressCount: active.filter((o) => o.status === "בטיפול").length,
      readyCount: active.filter((o) => o.status === "מוכנה לאיסוף/משלוח").length,
      urgentCount: active.filter((o) => o.priority === "urgent" && o.status !== "סופקה").length,
      todayCount: active.filter((o) => isSameLocalDay(o.createdAt)).length,
    };
  }, [orders]);

  const visibleColumns = showDelivered ? COLUMNS : COLUMNS.filter((c) => c.status !== "סופקה");

  return (
    <div className="page-stack">
      {/* Top Live Header */}
      <section className="card detail-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600">
              <Radio size={22} className={liveEnabled ? "animate-pulse" : ""} aria-hidden />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold m-0">לוח הזמנות לייב — מורן</h1>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    liveEnabled
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      liveEnabled ? "animate-pulse bg-emerald-500" : "bg-slate-400"
                    }`}
                  />
                  {liveEnabled ? "מתעדכן בלייב (כל 5 שנ׳)" : "מושהה"}
                </span>
              </div>
              <p className="muted mt-0.5 text-xs flex items-center gap-1.5">
                <Clock size={13} aria-hidden /> עדכון אחרון: <bdi dir="ltr">{lastUpdated}</bdi>
                {syncing && <span>· מסנכרן…</span>}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refreshOrders()}
              disabled={syncing}
            >
              <RefreshCw size={15} className={syncing ? "animate-spin" : ""} /> רענון עכשיו
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLiveEnabled((prev) => !prev)}
            >
              {liveEnabled ? <Pause size={15} /> : <Play size={15} />}
              {liveEnabled ? "השהיית לייב" : "הפעלת לייב"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSoundEnabled((prev) => !prev)}
              title="התראת צליל להזמנה חדשה"
            >
              {soundEnabled ? <Bell size={15} /> : <BellOff size={15} />}
              {soundEnabled ? "צליל פעיל" : "צליל מושתק"}
            </Button>
            <Button type="button" variant="ghost" size="sm" asChild>
              <Link href="/orders">
                <ArrowRight size={15} /> חזרה להזמנות
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* New Order Live Alert Banner */}
      {newOrderBanner && (
        <section
          role="status"
          className="card flex flex-wrap items-center justify-between gap-3 border-2 border-emerald-500 bg-emerald-50/90 p-4"
        >
          <div className="flex items-center gap-2.5 text-emerald-950">
            <Volume2 size={20} className="text-emerald-600 shrink-0" aria-hidden />
            <div>
              <strong>
                התקבלה הזמנה חדשה! <bdi dir="ltr">{newOrderBanner.number}</bdi> · סוכן:{" "}
                {newOrderBanner.createdByName}
              </strong>
              <p className="text-xs text-emerald-800 m-0">
                {newOrderBanner.items.map((i) => `${i.modelName} ×${i.quantity}`).join(" · ")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="soft" asChild>
              <Link href={`/orders/${newOrderBanner.id}`}>צפייה בהזמנה</Link>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setNewOrderBanner(null)}
            >
              סגירה
            </Button>
          </div>
        </section>
      )}

      {syncError && (
        <p role="alert" className="error-message">
          {syncError}
        </p>
      )}

      {/* Live KPI Summary */}
      <section className="kpi-summary-strip" aria-label="מדדי הזמנות בלייב">
        <div className="kpi-summary-card card">
          <span className="kpi-summary-icon tone-blue" aria-hidden>
            <Bell size={19} />
          </span>
          <div>
            <strong>{kpis.newCount}</strong>
            <span>חדשות ממתינות</span>
          </div>
        </div>
        <div className="kpi-summary-card card">
          <span className="kpi-summary-icon tone-amber" aria-hidden>
            <Clock size={19} />
          </span>
          <div>
            <strong>{kpis.inProgressCount}</strong>
            <span>בטיפול</span>
          </div>
        </div>
        <div className="kpi-summary-card card">
          <span className="kpi-summary-icon tone-green" aria-hidden>
            <Check size={19} />
          </span>
          <div>
            <strong>{kpis.readyCount}</strong>
            <span>מוכנות לאיסוף/משלוח</span>
          </div>
        </div>
        <div className="kpi-summary-card card">
          <span className="kpi-summary-icon tone-neutral" aria-hidden>
            <Zap size={19} />
          </span>
          <div>
            <strong>{kpis.todayCount}</strong>
            <span>הזמנות היום ({kpis.urgentCount} דחופות)</span>
          </div>
        </div>
      </section>

      {/* Search & Quick Filters */}
      <section className="card p-3 flex flex-wrap items-center gap-2.5">
        <div className="search-field w-full min-w-0 sm:w-auto sm:flex-1">
          <Search size={17} aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="חיפוש מהיר לפי דגם, סוכן, לקוח או מספר הזמנה…"
            aria-label="חיפוש הזמנות בלוח לייב"
          />
        </div>
        <button
          type="button"
          onClick={() => setUrgentOnly((prev) => !prev)}
          className={`order-filter-pill ${urgentOnly ? "is-active" : ""}`}
        >
          <Zap size={13} aria-hidden /> דחופות בלבד ({kpis.urgentCount})
        </button>
        <button
          type="button"
          onClick={() => setShowDelivered((prev) => !prev)}
          className={`order-filter-pill ${showDelivered ? "is-active" : ""}`}
        >
          {showDelivered ? "מציג גם שסופקו" : "מסתיר הזמנות שסופקו"}
        </button>
      </section>

      {/* Live Columns Board */}
      <section
        className={`grid gap-4 items-start ${
          visibleColumns.length === 4
            ? "grid-cols-1 md:grid-cols-2 xl:grid-cols-4"
            : "grid-cols-1 md:grid-cols-3"
        }`}
        aria-label="עמודות הזמנות בלייב"
      >
        {visibleColumns.map((col) => {
          const colOrders = filteredOrders.filter((o) => o.status === col.status);
          return (
            <div key={col.status} className={`card p-3.5 ${col.accent}`}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold m-0">{col.title}</h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                  {colOrders.length}
                </span>
              </div>

              {colOrders.length === 0 ? (
                <p className="muted py-6 text-center text-xs">אין הזמנות בעמודה זו</p>
              ) : (
                <div className="grid gap-3">
                  {colOrders.slice(0, col.status === "סופקה" ? 15 : 50).map((order) => {
                    const isHighlighted = highlightedIds.has(order.id);
                    const waHref = buildMoranOrderWhatsappUrl(order, moranPhone, pickupAddress);
                    return (
                      <article
                        key={order.id}
                        className={`rounded-2xl border p-3 transition ${
                          isHighlighted
                            ? "border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-400/50"
                            : "border-slate-200 bg-white/90"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <Link
                            href={`/orders/${order.id}?returnTo=${encodeURIComponent("/orders/live")}`}
                            className="record-number text-xs font-bold"
                            dir="ltr"
                          >
                            {order.number}
                          </Link>
                          <div className="flex items-center gap-1">
                            {order.priority === "urgent" && (
                              <span className="status status-amber text-[11px]">
                                <Zap size={11} aria-hidden /> דחופה
                              </span>
                            )}
                            <Status value={order.status} />
                          </div>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
                          <strong>סוכן: {order.createdByName}</strong>
                          <span>{formatDate(order.createdAt, true)}</span>
                        </div>

                        {/* Items */}
                        <ul className="mt-2 grid gap-1.5 list-none p-0 m-0">
                          {order.items.map((item) => (
                            <li
                              key={item.id}
                              className="rounded-xl bg-slate-50 px-2.5 py-1.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <strong dir="ltr" className="text-slate-900">
                                  {item.modelName}
                                </strong>
                                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-800">
                                  ×{item.quantity}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                                {item.agreedUnitPriceAgorot !== undefined ? (
                                  <span className="font-bold text-emerald-700">
                                    {formatShekels(item.agreedUnitPriceAgorot)}
                                  </span>
                                ) : item.catalogMsrpAgorot !== undefined ? (
                                  <span>מחירון: {formatShekels(item.catalogMsrpAgorot)}</span>
                                ) : null}
                                {item.color && <span>· צבע: {item.color}</span>}
                              </div>
                            </li>
                          ))}
                        </ul>

                        {/* Optional Customer / Delivery */}
                        {(order.customerName !== "הזמנה מהירה" ||
                          order.customerPhone ||
                          order.fulfillmentType === "delivery") && (
                          <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-600 grid gap-1">
                            {order.customerName !== "הזמנה מהירה" && (
                              <div>
                                <strong>{order.customerName}</strong>
                                {order.storeName ? ` · ${order.storeName}` : ""}
                              </div>
                            )}
                            {order.customerPhone && (
                              <a href={phoneHref(order.customerPhone)} className="phone-link text-[11px]">
                                <Phone size={11} aria-hidden />
                                <bdi dir="ltr">{order.customerPhone}</bdi>
                              </a>
                            )}
                            <div className="flex items-center gap-1">
                              {order.fulfillmentType === "delivery" ? (
                                <>
                                  <Truck size={12} aria-hidden /> משלוח: {order.deliveryAddress}
                                </>
                              ) : (
                                <>
                                  <MapPin size={12} aria-hidden /> איסוף עצמי
                                </>
                              )}
                            </div>
                          </div>
                        )}

                        {order.notes && (
                          <p className="mt-1.5 rounded-lg bg-amber-50/70 px-2 py-1 text-[11px] text-amber-950 m-0">
                            {order.notes}
                          </p>
                        )}

                        {/* 1-Click Actions */}
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
                          {col.nextStatus && col.nextLabel && (
                            <Button
                              type="button"
                              size="sm"
                              variant="soft"
                              disabled={busyOrderId === order.id}
                              onClick={() => void advanceOrderStatus(order, col.nextStatus!)}
                              className="flex-1"
                            >
                              {busyOrderId === order.id ? "מעדכן…" : col.nextLabel}
                              <ArrowLeft size={13} />
                            </Button>
                          )}
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="button button-outline button-sm"
                            title="פתיחה בוואטסאפ"
                          >
                            <MessageCircle size={14} />
                          </a>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
