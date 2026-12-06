"use client";

import { useState } from "react";
import {
  Camera,
  CheckCircle2,
  Eye,
  Pause,
  Play,
  Rotate3D,
  ShieldCheck,
  Sun,
  Sunset,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { BeachScene } from "@/components/three/BeachScene";
import { SceneFallback } from "@/components/three/SceneFallback";
import type { GraphicsQualityProfile } from "@/components/three/AdaptiveQualityManager";
import type { CoastalLightingMode } from "@/components/three/AtmosphericSky";
import type { CoastalCameraPreset } from "@/components/three/CameraController";
import { useProposalState } from "./ProposalStateContext";

export interface CinematicHeroProps {
  customerDisplay: string;
  customerType: "private" | "store";
  modelName: string;
  deviceType?: string;
  formattedPayable: string;
  quantity: number;
  vatLabel: string;
  productMode: "3d" | "photo";
  model3dUrl?: string;
  productImageUrl?: string;
  keyBadges: Array<{ label: string; value: string }>;
}

/**
 * ProposalHeader + SECTION 01 — Full-Bleed Mediterranean 3D Hero Stage.
 * Keeps the beach stage wide, trims the opening card to model name, total price,
 * up to 3 key specs, and ONE status-aware primary action.
 */
export function CinematicHero({
  customerDisplay,
  customerType,
  modelName,
  deviceType,
  formattedPayable,
  quantity,
  vatLabel,
  productMode,
  model3dUrl,
  productImageUrl,
  keyBadges,
}: CinematicHeroProps) {
  const { accepted } = useProposalState();
  const [motionPaused, setMotionPaused] = useState(false);
  const [qualityProfile, setQualityProfile] = useState<GraphicsQualityProfile>("BALANCED");
  const [cameraPreset, setCameraPreset] = useState<CoastalCameraPreset>("wide");
  const [lightingMode, setLightingMode] = useState<CoastalLightingMode>("daylight");

  const handlePresetSelect = (preset: CoastalCameraPreset, mood?: CoastalLightingMode) => {
    setCameraPreset(preset);
    if (mood) setLightingMode(mood);
  };

  const heroSpecs = keyBadges.slice(0, 3);
  const isVerified3D = productMode === "3d" && Boolean(model3dUrl);

  return (
    <>
      <header className="proposal-header">
        <Brand />
        <span className="proposal-header-customer">
          {customerType === "store"
            ? `הצעה מסחרית עבור ${customerDisplay}`
            : `הצעה אישית עבור ${customerDisplay}`}
        </span>
        <nav className="proposal-header-actions" aria-label="פעולות בראש הצעת המחיר">
          <button
            type="button"
            className="proposal-motion-toggle"
            aria-pressed={motionPaused}
            onClick={() => setMotionPaused((prev) => !prev)}
            title={motionPaused ? "הפעלת תנועת גלים וסביבה" : "השהיית תנועת גלים וסביבה"}
          >
            {motionPaused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
            <span>{motionPaused ? "הפעלת תנועה" : "השהיית תנועה"}</span>
          </button>

          {accepted ? (
            <div className="proposal-header-approved-group">
              <span className="proposal-status-chip is-approved">
                <CheckCircle2 size={14} aria-hidden />
                <span>ההצעה אושרה</span>
              </span>
              <a href="#proposal-next-steps" className="proposal-header-cta is-approved">
                מה קורה עכשיו
              </a>
            </div>
          ) : (
            <a href="#chapter-quote" className="proposal-header-cta">
              לפרטי ההצעה ולאישור <span aria-hidden>↙</span>
            </a>
          )}
        </nav>
      </header>

      <section className="proposal-cinematic-hero" aria-labelledby="proposal-title">
        <div className="proposal-hero-canvas-layer" data-quality-profile={qualityProfile}>
          {/* Instant LCP hero image shown immediately while WebGL beach scene initializes */}
          <SceneFallback productName={modelName} imageUrl={productImageUrl} />
          <BeachScene
            productName={modelName}
            productMode={isVerified3D ? "3d" : "photo"}
            model3dUrl={isVerified3D ? model3dUrl : undefined}
            productImageUrl={productImageUrl}
            motionPaused={motionPaused}
            cameraPreset={cameraPreset}
            lightingMode={lightingMode}
            interactiveDrag
            onQualityChange={setQualityProfile}
          />
          <div className="proposal-hero-scrim" aria-hidden />
        </div>

        <div className="proposal-hero-inner">
          {/* Focused Opening Card: Model Name, Total Price, up to 3 Key Specs, ONE Primary Action */}
          <div className="proposal-hero-content">
            <div className="proposal-hero-eyebrow-row">
              <span className="proposal-kicker">
                {customerType === "store" ? `הצעה עבור ${customerDisplay}` : `הצעה אישית עבור ${customerDisplay}`}
              </span>
              {deviceType && <span className="proposal-device-pill">{deviceType}</span>}
            </div>

            <h1 id="proposal-title">
              <bdi dir="ltr">{modelName}</bdi>
            </h1>

            <div className="proposal-hero-price-block">
              <span>מחיר כולל</span>
              <strong dir="ltr">{formattedPayable}</strong>
              <small>
                {quantity} {quantity === 1 ? "יחידה" : "יחידות"} · {vatLabel}
              </small>
            </div>

            {heroSpecs.length > 0 && (
              <dl className="proposal-hero-QuickSpecs" aria-label="נתוני מפתח">
                {heroSpecs.map((badge) => (
                  <div key={badge.label}>
                    <dt>{badge.label}</dt>
                    <dd>
                      <bdi dir="ltr">{badge.value}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
            )}

            <div className="proposal-hero-commercial-bar">
              {accepted ? (
                <div className="proposal-hero-approved-box" role="status">
                  <span className="proposal-status-chip is-approved">
                    <CheckCircle2 size={16} aria-hidden />
                    <span>ההצעה אושרה</span>
                  </span>
                  <a href="#proposal-next-steps" className="proposal-primary-cta is-approved">
                    מה קורה עכשיו
                  </a>
                </div>
              ) : (
                <a href="#chapter-quote" className="proposal-primary-cta">
                  <ShieldCheck size={18} aria-hidden />
                  <span>לפרטי ההצעה ולאישור</span>
                </a>
              )}
            </div>
          </div>

          {/* Wide Beach Stage Controls — Explicit 3D vs Beach Camera Labels */}
          <div className="proposal-hero-stage-window">
            <div
              className="proposal-stage-controls-dock"
              role="group"
              aria-label={isVerified3D ? "בקרת תצוגת הדגם וסביבת החוף" : "בקרת מצלמת החוף והתאורה"}
            >
              <div className="proposal-stage-location-pill">
                {isVerified3D ? (
                  <>
                    <Rotate3D size={14} aria-hidden />
                    <span>סיבוב הדגם · גרירה על הבמה</span>
                  </>
                ) : (
                  <>
                    <Camera size={14} aria-hidden />
                    <span>מצלמת החוף · גרירה להזזת המבט</span>
                  </>
                )}
              </div>

              <div className="proposal-stage-pills">
                <button
                  type="button"
                  className="proposal-stage-pill"
                  aria-pressed={cameraPreset === "wide" && lightingMode === "daylight"}
                  onClick={() => handlePresetSelect("wide", "daylight")}
                >
                  <Eye size={14} aria-hidden />
                  <span>מבט רחב</span>
                </button>
                <button
                  type="button"
                  className="proposal-stage-pill"
                  aria-pressed={cameraPreset === "closeup"}
                  onClick={() => handlePresetSelect("closeup")}
                >
                  <Camera size={14} aria-hidden />
                  <span>תקריב</span>
                </button>
                <button
                  type="button"
                  className="proposal-stage-pill"
                  aria-pressed={cameraPreset === "sunset" && lightingMode === "golden"}
                  onClick={() => handlePresetSelect("sunset", "golden")}
                >
                  <Sunset size={14} aria-hidden />
                  <span>שקיעה</span>
                </button>
                <button
                  type="button"
                  className="proposal-stage-pill is-lighting"
                  aria-pressed={lightingMode === "golden"}
                  onClick={() =>
                    setLightingMode((prev) => (prev === "daylight" ? "golden" : "daylight"))
                  }
                >
                  {lightingMode === "golden" ? (
                    <Sunset size={14} aria-hidden />
                  ) : (
                    <Sun size={14} aria-hidden />
                  )}
                  <span>{lightingMode === "golden" ? "אור שקיעה" : "אור יום"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
