import type { Metadata } from "next";
import { authorizedUser } from "@/lib/auth/page";
import { getQuickModelSuggestions } from "@/lib/assistant/tools";
import { CrmAiClient } from "./crm-ai-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "סוכן AI חכם" };

export default async function CrmAiPage() {
  const [user, quickModels] = await Promise.all([
    authorizedUser(),
    getQuickModelSuggestions(),
  ]);

  return (
    <CrmAiClient
      userName={user.name}
      userRole={user.role}
      quickModels={quickModels}
    />
  );
}
