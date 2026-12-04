import { rpcUntyped } from "@/lib/waitlist-rpc";
import { useEffect, useState } from "react";
import { getCookieConsent } from "@/lib/cookie-consent";

export type ListingAnalyticsEvent =
  | "impression"
  | "click"
  | "view"
  | "save"
  | "chat"
  | "whatsapp"
  | "phone"
  | "share";

export type ShopAnalyticsEvent = "visit" | "product_click" | "whatsapp" | "phone" | "share";

export type ArtisanAnalyticsEvent =
  | "profile_view"
  | "contact_click"
  | "whatsapp"
  | "call"
  | "share";

const SESSION_KEY = "tile-analytics-session";
let memorySessionId: string | null = null;
const queuedImpressions = new Set<string>();
const impressionQueue: string[] = [];
let impressionFlushTimer: ReturnType<typeof setTimeout> | null = null;

function createSessionId(): string {
  return globalThis.crypto.randomUUID();
}

function getSessionId(): string | null {
  if (typeof window === "undefined" || getCookieConsent()?.analytics !== true) return null;

  try {
    const stored = window.sessionStorage.getItem(SESSION_KEY);
    if (stored) return stored;
    const created = createSessionId();
    window.sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    memorySessionId ??= createSessionId();
    return memorySessionId;
  }
}

async function sendEvent(rpc: string, args: Record<string, unknown>): Promise<boolean> {
  try {
    const sessionId = getSessionId();
    if (!sessionId) return false;
    const { error } = await rpcUntyped(rpc, { ...args, p_session_id: sessionId });
    return !error;
  } catch {
    // Analytics must never interrupt navigation, contact actions, or checkout.
    return false;
  }
}

export function useAnalyticsConsent() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const sync = () => {
      const allowed = getCookieConsent()?.analytics === true;
      if (!allowed) {
        try {
          window.sessionStorage.removeItem(SESSION_KEY);
        } catch {
          // Storage may be unavailable in private browsing modes.
        }
        memorySessionId = null;
      }
      setEnabled(allowed);
    };

    sync();
    window.addEventListener("tile:cookie-consent-updated", sync);
    return () => window.removeEventListener("tile:cookie-consent-updated", sync);
  }, []);

  return enabled;
}

export function trackListingEvent(listingId: string, event: ListingAnalyticsEvent) {
  return sendEvent("track_listing_event", {
    p_listing_id: listingId,
    p_event_type: event,
  });
}

function flushImpressionQueue() {
  impressionFlushTimer = null;
  const listingId = impressionQueue.shift();
  if (!listingId) return;

  void trackListingEvent(listingId, "impression").finally(() => {
    if (impressionQueue.length > 0) {
      impressionFlushTimer = setTimeout(flushImpressionQueue, 100);
    }
  });
}

export function queueListingImpression(listingId: string) {
  if (queuedImpressions.has(listingId)) return;
  queuedImpressions.add(listingId);
  impressionQueue.push(listingId);
  if (impressionFlushTimer === null) {
    impressionFlushTimer = setTimeout(flushImpressionQueue, 100);
  }
}

export function trackShopEvent(shopId: string, event: ShopAnalyticsEvent) {
  return sendEvent("track_shop_event", {
    p_shop_id: shopId,
    p_event_type: event,
  });
}

export function trackArtisanEvent(artisanId: string, event: ArtisanAnalyticsEvent) {
  return sendEvent("track_artisan_event", {
    p_artisan_id: artisanId,
    p_event_type: event,
  });
}

