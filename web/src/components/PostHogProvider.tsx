"use client";

import { useEffect } from "react";
import { AnalyticsConsentBanner } from "@/components/AnalyticsConsent";
import { initPostHog } from "@/lib/posthog";

/**
 * Mounts the consent banner on every page, and starts PostHog on page load for
 * a visitor who has already opted in. For anyone else initPostHog does nothing,
 * and the consent component starts it when they opt in.
 */
export default function PostHogProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  useEffect(() => {
    initPostHog();
  }, []);

  return (
    <>
      {children}
      <AnalyticsConsentBanner />
    </>
  );
}
