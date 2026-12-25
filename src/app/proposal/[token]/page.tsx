import type { Metadata } from "next";
import { resolveSafePublicOrigin } from "@/lib/api-guard";
import Image from "next/image";
import { notFound } from "next/navigation";
import {
  extractBatteryCapacityAh,
  extractBatteryVoltage,
  extractKeySpecs,
  getModelImages,
} from "@/components/catalog/catalog-utils";
import { CinematicHero } from "@/components/proposal/CinematicHero";
import {
  ProposalDesktopChapterRail,
  ProposalMobileChapterBar,
  ProposalMobileStickyBar,
} from "@/components/proposal/ProposalChapterNav";
import { ProposalStateProvider } from "@/components/proposal/ProposalStateContext";
import { ProductHighlights } from "@/components/proposal/ProductHighlights";
import { ProductStorytelling } from "@/components/proposal/ProductStorytelling";
import { ProposalWhatsappButton } from "@/components/proposal/ProposalWhatsappButton";
import { TechnicalSpecifications } from "@/components/proposal/TechnicalSpecifications";
import { getProposalHeroCutoutUrl } from "@/lib/catalog/coastal-assets";
import { publicCatalogModels } from "@/lib/catalog/public-model";
import { catalogModels } from "@/lib/json-db/queries";
import { quoteTotal } from "@/lib/quotes/pricing";
import { resolveProposalMedia } from "@/lib/quotes/proposal-media";
import { quoteByToken } from "@/lib/quotes/service";
import { AcceptQuote } from "./accept-quote";
import { ProposalShowroom } from "./proposal-showroom";

export const dynamic = "force-dynamic";

/** Formats prices cleanly: "4,200 ₪" on whole amounts (no .00), preserving exact agorot when fractional */
const shekels = (agorot: number) => {
  const isWhole = agorot % 100 === 0;
  return new Intl.NumberFormat("he-IL", {
    style: "currency",
    currency: "ILS",
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(agorot / 100);
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const quote = await quoteByToken(token);
  if (!quote) {
    return {
      title: "הצעת מחיר אישית",
      robots: { index: false, follow: false },
    };
  }
  const customer =
    quote.customerType === "store" ? quote.storeName || quote.customerName : quote.customerName;
  const price = quoteTotal(quote);

  const origin = resolveSafePublicOrigin();
  const ogImageUrl = origin
    ? `${origin}/api/quotes/${token}/og-image`
    : `/api/quotes/${token}/og-image`;

  return {
    title: "הצעת מחיר אישית",
    description: `הצעת מחיר אישית עבור ${customer} לדגם ${quote.modelName} (${shekels(price.payableAgorot)})`,
    robots: { index: false, follow: false },
    openGraph: {
      title: `הצעת מחיר אישית עבור ${customer} — ${quote.modelName} | קורטז`,
      description: `הצעת מחיר מותאמת אישית לדגם ${quote.modelName} מאת קורטז (${shekels(price.payableAgorot)})`,
      type: "website",
      locale: "he_IL",
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          type: "image/png",
          alt: `${quote.modelName} — CORTEZ`,
        },
      ],
    },
  };
}

export default async function ProposalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const quote = await quoteByToken(token);
  if (!quote) notFound();

  const storedModel = (await catalogModels()).find((item) => item.id === quote.modelId);
  const model = storedModel ? publicCatalogModels([storedModel])[0] : undefined;
  const price = quoteTotal(quote);
  const customer =
    quote.customerType === "store" ? quote.storeName || quote.customerName : quote.customerName;

  const media = model ? resolveProposalMedia(model) : undefined;
  const primaryExhibitUrl = model
    ? getProposalHeroCutoutUrl(model) || media?.poster || getModelImages(model)[0]
    : undefined;

  const keySpecs = model ? extractKeySpecs(model) : null;
  const voltage = model ? extractBatteryVoltage(model) : null;
  const capacityAh = model ? extractBatteryCapacityAh(model) : null;
  const computedWh = voltage && capacityAh ? Math.round(voltage * capacityAh) : null;

  const keyBadges: Array<{ label: string; value: string }> = [];
  if (keySpecs?.battery) keyBadges.push({ label: "סוללה", value: keySpecs.battery });
  if (keySpecs?.range) keyBadges.push({ label: "טווח נסיעה", value: keySpecs.range });
  if (computedWh && keyBadges.length < 3) keyBadges.push({ label: "אנרגיה", value: `${computedWh} Wh` });
  if (keySpecs?.highlight && keySpecs.highlight.value.trim() !== "מנוע עוצמתי" && keyBadges.length < 3) {
    keyBadges.push(keySpecs.highlight);
  }
  for (const spec of model?.specs ?? []) {
    if (keyBadges.length >= 3) break;
    if (spec.label.includes("מנוע") && spec.value.trim() === "מנוע עוצמתי") continue;
    if (!keyBadges.some((b) => b.label === spec.label)) {
      keyBadges.push({ label: spec.label, value: spec.value });
    }
  }

  const vatLabel = quote.vatMode === "included" ? "כולל מע״מ" : "בתוספת מע״מ";
  const quoteRefCode = quote.id.slice(0, 8).toUpperCase();
  const formattedIssueDate = quote.createdAt
    ? new Intl.DateTimeFormat("he-IL", { day: "2-digit", month: "2-digit", year: "numeric" }).format(
        new Date(quote.createdAt),
      )
    : null;
  const formattedPayable = shekels(price.payableAgorot);
  const isAccepted = quote.status === "accepted";

  return (
    <ProposalStateProvider initialAccepted={isAccepted}>
      <main className="proposal-page" dir="rtl" lang="he">
        {/* OPENING WIDE COASTAL HERO STAGE */}
        <CinematicHero
          customerDisplay={customer}
          customerType={quote.customerType}
          modelName={quote.modelName}
          deviceType={model?.device}
          formattedPayable={formattedPayable}
          quantity={quote.quantity}
          vatLabel={vatLabel}
          productMode={media?.kind === "3d" ? "3d" : "photo"}
          model3dUrl={media?.kind === "3d" ? media.url : undefined}
          productImageUrl={primaryExhibitUrl}
          keyBadges={keyBadges.slice(0, 3)}
        />

        {/* MOBILE COMPACT STICKY CHAPTER SELECTOR */}
        <ProposalMobileChapterBar />

        <div className="proposal-shell proposal-chapter-shell">
          {/* DESKTOP SLIM STICKY SIDE CHAPTER RAIL */}
          <ProposalDesktopChapterRail />

          <div className="proposal-chapters-main">
            {/* CHAPTER 01 — OVERVIEW (סקירה) */}
            <div id="chapter-overview" className="proposal-chapter-section">
              {model ? (
                <ProductHighlights
                  model={model}
                  summary={model.summary || "הדגם וההצעה האישית שלך מחברת קורטז, מוכנים להחלטה."}
                />
              ) : (
                <section className="proposal-highlights" id="proposal-highlights">
                  <div className="proposal-section-heading">
                    <span>01 / סקירה</span>
                    <h2>
                      <bdi dir="ltr">{quote.modelName}</bdi>
                    </h2>
                    <p>הצעת המחיר האישית שלך מאת קורטז מרוכזת כאן עם כל הפרטים לפני אישור.</p>
                  </div>
                </section>
              )}
            </div>

            {/* CHAPTER 02 — MODEL SHOWCASE (תצוגת הדגם) */}
            <div id="chapter-showcase" className="proposal-chapter-section proposal-showroom-section">
              {model && media ? (
                <ProposalShowroom model={model} media={media} />
              ) : (
                <section className="proposal-missing-model">
                  <span>02 / תצוגת הדגם</span>
                  <h2>
                    <bdi dir="ltr">{quote.modelName}</bdi>
                  </h2>
                  <p>תמונות ופרטי הדגם אינם זמינים כרגע. פרטי ההצעה מופיעים בפרק הצעת המחיר למטה.</p>
                </section>
              )}
            </div>

            {/* CHAPTER 03 — SPECIFICATIONS & STORYTELLING (מפרט) */}
            <div id="chapter-specs" className="proposal-chapter-section">
              {model && <ProductStorytelling model={model} />}
              {model ? (
                <TechnicalSpecifications model={model} />
              ) : (
                <section className="proposal-product-details" id="proposal-specs">
                  <div className="proposal-section-heading">
                    <span>03 / מפרט</span>
                    <h2>מפרט הדגם</h2>
                    <p>מפרט הדגם המפורט יימסר על ידי נציג קורטז.</p>
                  </div>
                </section>
              )}
            </div>

            {/* CHAPTER 04 — QUOTATION SUMMARY & APPROVAL (הצעת מחיר) */}
            <section
              id="chapter-quote"
              className="proposal-chapter-section proposal-closing-section"
              aria-labelledby="offer-title"
            >
              <aside className="proposal-offer" id="offer">
                <div className="proposal-offer-top">
                  <span>04 / הצעת מחיר</span>
                  <span dir="ltr">CORTEZ QUOTE · #{quoteRefCode}</span>
                </div>

                <div className="proposal-offer-doc-header">
                  <div>
                    <h2 id="offer-title">
                      {quote.customerType === "store"
                        ? `הצעה מסחרית עבור ${customer}`
                        : `הצעה אישית עבור ${customer}`}
                    </h2>
                    <p className="proposal-offer-description">
                      {quote.customerType === "store"
                        ? "מסמך הצעת מחיר רשמי לחנות מטעם קורטז."
                        : "סיכום תנאי העסקה והמחיר האישי שלך לפני אישור."}
                    </p>
                  </div>
                  {formattedIssueDate && (
                    <div className="proposal-offer-date-meta">
                      <small>תאריך הפקה</small>
                      <strong dir="ltr">{formattedIssueDate}</strong>
                    </div>
                  )}
                </div>

                <div className="proposal-offer-product-card">
                  {primaryExhibitUrl && (
                    <div className="proposal-offer-thumb" aria-hidden>
                      <Image
                        src={primaryExhibitUrl}
                        alt=""
                        fill
                        sizes="96px"
                        unoptimized
                      />
                    </div>
                  )}
                  <div className="proposal-offer-product-meta">
                    {model?.device && (
                      <small className="proposal-offer-device">{model.device}</small>
                    )}
                    <div className="proposal-offer-product">
                      <bdi dir="ltr">{quote.modelName}</bdi>
                      <strong>
                        {quote.quantity} {quote.quantity === 1 ? "יחידה" : "יחידות"}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Clear Reading Order: Quantity -> Discount (if any) -> VAT -> Final Total */}
                <dl className="proposal-price-list" aria-label="פירוט מחיר ההצעה">
                  <div>
                    <dt>כמות</dt>
                    <dd>
                      {quote.quantity} {quote.quantity === 1 ? "יחידה" : "יחידות"}
                      {quote.totalPriceAgorot === undefined && (
                        <span className="proposal-price-unit-note">
                          {" "}
                          (<bdi dir="ltr">{shekels(quote.unitPriceAgorot)}</bdi> ליחידה · ביניים{" "}
                          <bdi dir="ltr">{shekels(price.subtotalAgorot)}</bdi>)
                        </span>
                      )}
                      {quote.totalPriceAgorot !== undefined && (
                        <span className="proposal-price-unit-note">
                          {" "}
                          (ביניים <bdi dir="ltr">{shekels(price.subtotalAgorot)}</bdi>)
                        </span>
                      )}
                    </dd>
                  </div>

                  {price.discountAgorot > 0 && (
                    <div className="proposal-discount">
                      <dt>הנחה</dt>
                      <dd dir="ltr">−{shekels(price.discountAgorot)}</dd>
                    </div>
                  )}

                  <div>
                    <dt>מע״מ</dt>
                    <dd>
                      {quote.vatMode === "included" ? (
                        "כלול במחיר"
                      ) : (
                        <bdi dir="ltr">{shekels(price.vatAgorot)}</bdi>
                      )}
                    </dd>
                  </div>

                  <div className="proposal-grand-total">
                    <dt>סכום סופי לתשלום</dt>
                    <dd dir="ltr">{formattedPayable}</dd>
                  </div>
                </dl>

                <div id="proposal-accept" className="proposal-approval-zone">
                  <div className="proposal-approval-badge">
                    <span>{isAccepted ? "סטטוס ההצעה" : "אישור ההצעה"}</span>
                  </div>
                  <AcceptQuote token={token} accepted={isAccepted} />
                </div>

                <ProposalWhatsappButton
                  quote={{
                    shareToken: token,
                    customerName: quote.customerName,
                    customerType: quote.customerType,
                    storeName: quote.storeName,
                    modelName: quote.modelName,
                    quantity: quote.quantity,
                    unitPriceAgorot: quote.unitPriceAgorot,
                    totalPriceAgorot: quote.totalPriceAgorot,
                    discount: quote.discount,
                    vatMode: quote.vatMode,
                    vatBasisPoints: quote.vatBasisPoints,
                  }}
                  model={
                    model
                      ? {
                          id: model.id,
                          name: model.name,
                          device: model.device,
                          summary: model.summary,
                          specs: model.specs,
                          imageUrl: model.imageUrl,
                          exhibitUrl: primaryExhibitUrl,
                        }
                      : undefined
                  }
                />

                <p className="proposal-note">
                  {quote.customerType === "store"
                    ? "אישור ההצעה מתעד את הזמנת החנות במערכת קורטז. לתיאום מועד אספקה ותנאי התחשבנות ניצור איתכם קשר."
                    : "אישור ההצעה מתעד את הסכמתך במערכת. לתיאום זמינות, מסירה ותשלום ניצור איתך קשר."}
                </p>
              </aside>
            </section>
          </div>
        </div>

        {/* SINGLE MOBILE STICKY BOTTOM BAR WITH TOTAL + STATUS-AWARE ACTION */}
        <ProposalMobileStickyBar formattedPayable={formattedPayable} />
      </main>
    </ProposalStateProvider>
  );
}
