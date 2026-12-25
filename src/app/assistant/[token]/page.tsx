import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import {
  ASSISTANT_SESSION_COOKIE,
  isValidAssistantPortalToken,
  verifyAssistantSessionCookie,
} from "@/lib/assistant/auth";
import { AssistantPortalClient } from "./assistant-portal-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "צ׳אט סוכן AI | Cortez",
  robots: { index: false, follow: false },
};

export default async function AssistantPortalPage(props: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await props.params;
  const valid = await isValidAssistantPortalToken(token);
  if (!valid) {
    notFound();
  }

  const cookieStore = await cookies();
  const sessionCookieValue = cookieStore.get(ASSISTANT_SESSION_COOKIE)?.value;
  const session = await verifyAssistantSessionCookie(sessionCookieValue, token);

  return (
    <AssistantPortalClient
      token={token}
      initialUnlocked={Boolean(session)}
    />
  );
}
