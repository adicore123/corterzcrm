import type { Metadata } from "next";
import { authorizedUser } from "@/lib/auth/page";
import { getQuickModelSuggestions, getUnlockGuideOptions } from "@/lib/assistant/tools";
import { CrmAiClient } from "./crm-ai-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "סוכן AI חכם" };

export default async function CrmAiPage() {
  const [user, quickModels, unlockGuides] = await Promise.all([
    authorizedUser(),
    getQuickModelSuggestions(),
    getUnlockGuideOptions(),
  ]);

  return (
    <CrmAiClient
      userName={user.name}
      userRole={user.role}
      quickModels={quickModels}
      unlockGuides={unlockGuides}
    />
  );
}
