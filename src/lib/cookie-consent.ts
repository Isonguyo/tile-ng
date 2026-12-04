export const COOKIE_CONSENT_KEY = "tile_cookie_consent_v1";

export type CookieConsent = {
  necessary: true;
  preferences: boolean;
  analytics: boolean;
  decidedAt: string;
};

export function getCookieConsent(): CookieConsent | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(window.localStorage.getItem(COOKIE_CONSENT_KEY) || "null") as CookieConsent | null;
  } catch {
    return null;
  }
}

export function openCookieSettings() {
  window.dispatchEvent(new Event("tile:cookie-settings"));
}
