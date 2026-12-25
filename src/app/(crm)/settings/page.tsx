import type { Metadata } from "next";
import { Settings as SettingsIcon, ShieldCheck } from "lucide-react";
import { ensureAssistantPortalToken } from "@/lib/assistant/auth";
import { ensureReadonlyApiKey } from "@/lib/readonly-api/auth";
import { authorizedUser } from "@/lib/auth/page";
import { ensureAgentInviteToken, publicUser } from "@/lib/auth/session";
import { usesBlobStorage } from "@/lib/json-db/blob-store";
import { listBackups, readCollection } from "@/lib/json-db/store";
import { DEFAULT_MORAN_WHATSAPP_DISPLAY } from "@/lib/orders/schema";
import { roleLabel } from "@/lib/presentation";
import { DEFAULT_PICKUP_ADDRESS } from "@/lib/validation/models";
import { AdminSettings, OwnPasswordControl } from "./settings-controls";

export const metadata: Metadata = { title: "הגדרות" };

export default async function SettingsPage() {
  const user = await authorizedUser();
  const [users, backups, activity, systemSettings, inviteCode, assistantPortalToken, readonlyApiKey] = user.role === "admin"
    ? await Promise.all([
        readCollection("users"),
        listBackups(),
        readCollection("activity"),
        readCollection("settings"),
        ensureAgentInviteToken(),
        ensureAssistantPortalToken(),
        ensureReadonlyApiKey(),
      ])
    : [[], [], [], {}, "", "", ""];
  const recentActivity = [...activity].reverse().slice(0, 25);

  return <div className="page-stack">
    <section className="module-hero-header card">
      <div className="module-hero-main">
        <span className="module-hero-icon tone-neutral" aria-hidden>
          <SettingsIcon size={24} />
        </span>
        <div className="page-title">
          <h1>הגדרות</h1>
          <p>{user.role === "admin" ? "חשבונות משתמשים, הגדרות עסק, גיבויים ויומן פעילות" : "פרטי החשבון והרשאות"}</p>
        </div>
      </div>
    </section>
    <section className="card detail-card">
      <div className="section-heading">
        <h2><span className="section-icon"><ShieldCheck size={18} /></span>החשבון שלי</h2>
        <OwnPasswordControl />
      </div>
      <dl className="details-grid">
        <div><dt>שם מלא</dt><dd>{user.name}</dd></div>
        <div><dt>שם משתמש</dt><dd><bdi dir="ltr">{user.username}</bdi></dd></div>
        <div><dt>הרשאה</dt><dd>{roleLabel[user.role]}</dd></div>
      </dl>
    </section>
    {user.role === "admin" && <AdminSettings users={users.map(publicUser)} self={user.id} backups={backups}
      activity={recentActivity} cloud={usesBlobStorage()} hasCustomDeletePassword={Boolean(systemSettings.deletePasswordHash)}
      pickupAddress={systemSettings.pickupAddress ?? DEFAULT_PICKUP_ADDRESS}
      ordersWhatsappPhone={systemSettings.ordersWhatsappPhone ?? DEFAULT_MORAN_WHATSAPP_DISPLAY}
      agentInviteCode={inviteCode}
      assistantPortalToken={assistantPortalToken}
      hasCustomAssistantPin={Boolean(systemSettings.assistantPinHash)}
      readonlyApiKey={readonlyApiKey} />}
  </div>;
}
