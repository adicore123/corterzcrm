"use client";

export function SceneFallback({
  productName,
  imageUrl,
}: {
  productName: string;
  imageUrl?: string;
}) {
  return (
    <div className="proposal-scene-fallback" aria-label={`תצוגת חוף עבור ${productName}`}>
      <div className="proposal-scene-fallback-sky" aria-hidden />
      <div className="proposal-scene-fallback-sea" aria-hidden />
      <div className="proposal-scene-fallback-sand" aria-hidden />
      {imageUrl && (
        <div className="proposal-scene-fallback-product">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl}
            alt={productName}
            loading="eager"
            decoding="async"
            fetchPriority="high"
          />
        </div>
      )}
    </div>
  );
}
