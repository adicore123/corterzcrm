import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  ExternalLink,
  FileText,
  MapPin,
  PackagePlus,
  Phone,
  Truck,
  UserRound,
  Zap,
} from "lucide-react";
import { modelThumbUrl, RecordNumber } from "@/components/record-cells";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { authorizedUser } from "@/lib/auth/page";
import { getCoastalAsset } from "@/lib/catalog/coastal-assets";
import { catalogModels } from "@/lib/json-db/queries";
import { readCollection } from "@/lib/json-db/store";
import { DEFAULT_MORAN_WHATSAPP_DISPLAY } from "@/lib/orders/schema";
import { listOrdersForUser } from "@/lib/orders/service";
import { buildMoranOrderWhatsappUrl } from "@/lib/orders/whatsapp";
import { formatDate, phoneHref } from "@/lib/presentation";
import { listQuotesForUser } from "@/lib/quotes/service";
import { DEFAULT_PICKUP_ADDRESS } from "@/lib/validation/models";
import { OrderDetailActions } from "./order-detail-actions";

export const dynamic = "force-dynamic";

const formatShekels = (agorot: number) => {
  const isWhole = agorot % 100 === 0;
  return new Intl.NumberFormat("he-IL", {
    style: "currency",
    currency: "ILS",
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(agorot / 100);
};

function safeReturnTo(raw: string | undefined): string {
  if (!raw) return "/orders";
  if (raw === "/orders" || raw.startsWith("/orders?")) return raw;
  return "/orders";
}

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await authorizedUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);

  const [orders, models, settings, quotes] = await Promise.all([
    listOrdersForUser(user),
    catalogModels(),
    readCollection("settings"),
    listQuotesForUser(user),
  ]);

  const order = orders.find((item) => item.id === id);
  if (!order) notFound();

  const modelsById = new Map(models.map((m) => [m.id, m]));
  const moranPhone = settings.ordersWhatsappPhone ?? DEFAULT_MORAN_WHATSAPP_DISPLAY;
  const pickupAddress = settings.pickupAddress ?? DEFAULT_PICKUP_ADDRESS;
  const waHref = buildMoranOrderWhatsappUrl(order, moranPhone, pickupAddress);
  const returnTo = safeReturnTo(typeof query.returnTo === "string" ? query.returnTo : undefined);
  const sourceQuote = order.sourceQuoteId
    ? quotes.find((q) => q.id === order.sourceQuoteId)
    : undefined;

  return (
    <div className="page-stack">
      <Link className="back-link" href={returnTo}>
        <ArrowRight size={16} aria-hidden /> חזרה להזמנות
      </Link>

      <div className="page-title title-with-action">
        <div>
          <h1>
            הזמנה <bdi dir="ltr">{order.number}</bdi>
          </h1>
          <div className="record-subline">
            <RecordNumber number={order.number} />
            <Status value={order.status} />
            {order.priority === "urgent" && (
              <span className="status status-amber">
                <Zap size={13} aria-hidden /> דחופה
              </span>
            )}
            <span className="status status-neutral">נפתחה ע״י {order.createdByName}</span>
          </div>
        </div>

        <OrderDetailActions order={order} userRole={user.role} whatsappHref={waHref} />
      </div>

      <section className="card detail-card">
        <div className="section-heading">
          <h2>
            <span className="section-icon">
              <UserRound size={18} />
            </span>
            פרטי לקוח ואספקה
          </h2>
        </div>

        <dl className="details-grid">
          <div>
            <dt>לקוח</dt>
            <dd>
              <strong>{order.customerName}</strong>
              {order.customerType === "store" && order.storeName ? ` · ${order.storeName}` : ""}
            </dd>
          </div>
          <div>
            <dt>סוג לקוח</dt>
            <dd>{order.customerType === "store" ? "חנות / עסק" : "לקוח פרטי"}</dd>
          </div>
          {order.customerPhone && (
            <div>
              <dt>טלפון</dt>
              <dd>
                <a href={phoneHref(order.customerPhone)} className="phone-link">
                  <Phone size={14} aria-hidden />
                  <bdi dir="ltr">{order.customerPhone}</bdi>
                </a>
              </dd>
            </div>
          )}
          <div>
            <dt>אופן אספקה</dt>
            <dd>
              {order.fulfillmentType === "delivery" ? (
                <span>
                  <Truck size={14} aria-hidden style={{ display: "inline", verticalAlign: "-2px" }} /> משלוח:{" "}
                  {order.deliveryAddress}
                </span>
              ) : (
                <span>
                  <MapPin size={14} aria-hidden style={{ display: "inline", verticalAlign: "-2px" }} /> איסוף עצמי ({pickupAddress})
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt>תאריך פתיחה</dt>
            <dd>{formatDate(order.createdAt, true)}</dd>
          </div>
          <div>
            <dt>עודכן לאחרונה</dt>
            <dd>{formatDate(order.updatedAt, true)}</dd>
          </div>
        </dl>

        {order.notes && (
          <div className="detail-notes">
            <h3>הערות למורן</h3>
            <p>{order.notes}</p>
          </div>
        )}
      </section>

      <section className="card detail-card">
        <div className="section-heading">
          <h2>
            <span className="section-icon">
              <PackagePlus size={18} />
            </span>
            כלים בהזמנה ({order.items.length})
          </h2>
        </div>

        <ul className="order-card-items">
          {order.items.map((item) => {
            const model = modelsById.get(item.modelId);
            const asset = model ? getCoastalAsset(model) : undefined;
            const thumb = modelThumbUrl(model) || model?.imageUrl || asset?.exhibitUrl;
            return (
              <li key={item.id} className="order-card-item-line">
                <div className="quote-row-model-info">
                  {thumb && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumb} alt="" aria-hidden className="quote-row-thumb" />
                  )}
                  <div>
                    <strong dir="ltr">{item.modelName}</strong>
                    <span>
                      {item.device}
                      {item.color ? ` · צבע: ${item.color}` : ""} · כמות:{" "}
                      <strong>
                        {item.quantity} {item.quantity === 1 ? "יחידה" : "יחידות"}
                      </strong>
                    </span>
                  </div>
                </div>

                {item.agreedUnitPriceAgorot !== undefined && (
                  <div className="order-agreed-price-pill">
                    <span>
                      נקבע עם הלקוח:{" "}
                      <strong dir="ltr">{formatShekels(item.agreedUnitPriceAgorot)}</strong>
                    </span>
                    {item.catalogMsrpAgorot !== undefined && item.catalogMsrpAgorot > 0 && (
                      <small className="muted" dir="ltr">
                        מחירון: {formatShekels(item.catalogMsrpAgorot)}
                      </small>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {sourceQuote && (
        <section className="card detail-card">
          <div className="section-heading">
            <h2>
              <span className="section-icon">
                <FileText size={18} />
              </span>
              הצעת מחיר מקושרת
            </h2>
            <Button asChild variant="outline" size="sm">
              <a
                href={`/proposal/${sourceQuote.shareToken}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                פתיחת הצעת הלקוח <ExternalLink size={14} />
              </a>
            </Button>
          </div>
          <p className="muted">
            הזמנה זו נוצרה מתוך הצעת המחיר לדגם <bdi dir="ltr">{sourceQuote.modelName}</bdi> עבור{" "}
            {sourceQuote.customerName}.
          </p>
        </section>
      )}
    </div>
  );
}
