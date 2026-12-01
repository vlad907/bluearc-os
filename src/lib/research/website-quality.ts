// Website-quality assessment for lead prospecting.
//
// Scores a business's web presence so we can target businesses with no site or
// a weak one. A business with no real/decent website is a strong lead for IT /
// web / networking services — exactly the pivot this filter supports.

import { fetchWebsiteRaw } from "@/lib/research/website";

export type WebPresence = "none" | "social_only" | "unreachable" | "weak" | "good";

export type WebsiteAssessment = {
  status: WebPresence;
  // true when the business is a good prospect for web/IT help (no/weak presence).
  weakPresence: boolean;
  reasons: string[];
};

// Hosts that are a directory/social page, not the business's own website.
const SOCIAL_OR_DIRECTORY_HOSTS = [
  "facebook.com",
  "m.facebook.com",
  "instagram.com",
  "linkedin.com",
  "yelp.com",
  "google.com",
  "business.site", // Google Business "website"
  "sites.google.com",
  "linktr.ee",
  "twitter.com",
  "x.com",
  "nextdoor.com",
  "tiktok.com",
];

// Markers of a parked / placeholder / unfinished site.
const PLACEHOLDER_MARKERS = [
  "coming soon",
  "under construction",
  "website is coming",
  "site coming soon",
  "this domain is parked",
  "domain is for sale",
  "buy this domain",
  "future home of",
  "default web site page",
  "godaddy.com",
  "account suspended",
];

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Assess a single website URL. `none` is handled by the caller (empty URL);
 * this classifies a URL that exists into social_only / unreachable / weak / good.
 */
export async function assessWebsite(url: string): Promise<WebsiteAssessment> {
  const host = hostOf(url);
  if (!host) {
    return { status: "weak", weakPresence: true, reasons: ["Invalid website URL"] };
  }

  if (SOCIAL_OR_DIRECTORY_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    return { status: "social_only", weakPresence: true, reasons: ["Only a social-media/directory page, no real website"] };
  }

  let html = "";
  try {
    const { raw } = await fetchWebsiteRaw(url);
    html = raw;
  } catch {
    return { status: "unreachable", weakPresence: true, reasons: ["Website did not load (down or broken)"] };
  }

  const reasons: string[] = [];
  const lower = html.toLowerCase();

  if (!/^https:\/\//i.test(url)) {
    reasons.push("No HTTPS (insecure)");
  }
  if (!/<meta[^>]+name=["']viewport["']/i.test(html)) {
    reasons.push("Not mobile-friendly (no viewport tag)");
  }

  // Strip tags for a rough visible-text length.
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length < 500) {
    reasons.push("Very little content (thin page)");
  }

  if (PLACEHOLDER_MARKERS.some((m) => lower.includes(m))) {
    reasons.push("Placeholder / parked / coming-soon page");
  }

  if (reasons.length === 0) {
    return { status: "good", weakPresence: false, reasons: [] };
  }
  return { status: "weak", weakPresence: true, reasons };
}

export function webPresenceLabel(status: WebPresence): string {
  switch (status) {
    case "none":
      return "No website";
    case "social_only":
      return "Social/directory only";
    case "unreachable":
      return "Broken / down";
    case "weak":
      return "Weak website";
    case "good":
      return "Good website";
  }
}
