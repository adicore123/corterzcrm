import type { Metadata } from "next";
import { authorizedUser } from "@/lib/auth/page";
import { getAiModelGuideOptions } from "@/lib/assistant/tools";
import { CrmAiClient } from "./crm-ai-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "סוכן AI חכם" };

export default async function CrmAiPage() {
  const [user, modelGuides] = await Promise.all([
    authorizedUser(),
    getAiModelGuideOptions(),
  ]);

  return (
    <CrmAiClient
      userName={user.name}
      userRole={user.role}
      unlockGuides={modelGuides}
    />
  );
}
