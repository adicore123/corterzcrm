"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import {
  shareQuoteImageAndTextOnWhatsapp,
  type QuoteWhatsappModelInfo,
  type ShareableQuote,
} from "@/lib/quotes/whatsapp";

export function ProposalWhatsappButton({
  quote,
  model,
}: {
  quote: ShareableQuote;
  model?: QuoteWhatsappModelInfo;
}) {
  const [hint, setHint] = useState("");

  async function handleShare() {
    setHint("");
    try {
      const result = await shareQuoteImageAndTextOnWhatsapp(quote, model);
      if (result.mode === "web-share") {
        setHint(
          result.phone
            ? `תמונת המוצר ומלל ההצעה הועברו לוואטסאפ (המספר ${result.phone} הועתק לחיפוש מהיר).`
            : "תמונת המוצר ומלל ההצעה הועברו לשיתוף בוואטסאפ.",
        );
      } else if (result.mode === "clipboard-wa") {
        setHint(
          result.phone
            ? `נפתח הצ׳אט עם ${result.phone} ותמונת המוצר הועתקה ללוח — לחצו Ctrl+V בצ׳אט להדבקת התמונה.`
            : "נפתח וואטסאפ ותמונת המוצר הועתקה ללוח — לחצו Ctrl+V בצ׳אט להדבקת התמונה.",
        );
      }
    } catch {
      // User dismissed share dialog
    }
  }

  return (
    <div className="proposal-whatsapp-share-box">
      <button
        type="button"
        className="proposal-whatsapp-btn"
        onClick={handleShare}
      >
        <MessageCircle size={18} aria-hidden />
        <span>
          {quote.customerPhone ? (
            <>
              שליחת תמונת המוצר + ההצעה בוואטסאפ (<bdi dir="ltr">{quote.customerPhone}</bdi>)
            </>
          ) : (
            "שיתוף ההצעה ותמונת המוצר בוואטסאפ"
          )}
        </span>
      </button>
      {hint && <small className="proposal-whatsapp-hint">{hint}</small>}
    </div>
  );
}
