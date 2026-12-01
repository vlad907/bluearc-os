import { NextRequest } from "next/server";

import { resolveWorkspace } from "@/lib/auth/workspace";
import { GooglePlacesClient, GooglePlacesError, type PlaceLead } from "@/lib/research/places";
import { assessWebsite, type WebPresence } from "@/lib/research/website-quality";

export const dynamic = "force-dynamic";

type WebPresenceFilter = "any" | "none_only" | "none_or_weak";

type PlacesBody = {
  organizationId?: unknown;
  location?: unknown;
  radius?: unknown;
  categories?: unknown;
  category?: unknown;
  missingWebsiteOnly?: unknown;
  webPresence?: unknown;
  minReviews?: unknown;
};

// Assess a batch of website URLs with bounded concurrency so a search of ~40
// businesses doesn't fire 40 simultaneous fetches.
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

async function readJsonBody(request: Request) {
  try {
    return (await request.json()) as PlacesBody;
  } catch {
    return null;
  }
}

function parseCategories(body: PlacesBody): string[] {
  const raw = body.categories ?? body.category;
  if (Array.isArray(raw)) {
    const list = raw.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean);
    return list.length ? list : ["business"];
  }
  if (typeof raw === "string" && raw.trim()) {
    const list = raw.split(",").map((item) => item.trim()).filter(Boolean);
    return list.length ? list : ["business"];
  }
  return ["business"];
}

export async function POST(request: NextRequest) {
  const body = await readJsonBody(request);

  if (!body) {
    return jsonError("Request body must be valid JSON", 400);
  }

  const workspace = await resolveWorkspace(request, body);

  if ("error" in workspace) {
    return workspace.error;
  }

  const apiKey = process.env.GOOGLE_PLACES_API_KEY ?? "";
  if (!apiKey.trim()) {
    return jsonError(
      "Google Places is not configured. Add GOOGLE_PLACES_API_KEY to the server environment (Places API + Geocoding API enabled).",
      400,
    );
  }

  const location = typeof body.location === "string" ? body.location.trim() : "";
  if (!location) {
    return jsonError("location is required (a place name, address, or 'lat,lng')", 400);
  }

  const rawRadius = typeof body.radius === "number" ? body.radius : Number(body.radius);
  const radius = Number.isFinite(rawRadius) ? Math.max(1000, Math.min(Math.round(rawRadius), 50000)) : 16000;
  const categories = parseCategories(body);

  // webPresence: "any" | "none_only" (no website) | "none_or_weak" (no site OR a
  // weak one). missingWebsiteOnly is kept for backward compatibility.
  const webPresence: WebPresenceFilter =
    body.webPresence === "none_only" || body.webPresence === "none_or_weak"
      ? body.webPresence
      : body.missingWebsiteOnly === true
        ? "none_only"
        : "any";

  const rawMinReviews = typeof body.minReviews === "number" ? body.minReviews : Number(body.minReviews);
  const minReviews = Number.isFinite(rawMinReviews) && rawMinReviews > 0 ? Math.round(rawMinReviews) : 0;

  try {
    const client = new GooglePlacesClient(apiKey);
    let businesses = await client.discoverBusinesses({
      location,
      radius,
      businessTypes: categories,
      missingWebsiteOnly: webPresence === "none_only",
    });

    // Size proxy: require at least `minReviews` Google reviews (treat unknown as 0).
    if (minReviews > 0) {
      businesses = businesses.filter((b) => (b.reviewCount ?? 0) >= minReviews);
    }

    // Attach a web-presence assessment and, when requested, keep only weak ones.
    type Scored = PlaceLead & { webStatus: WebPresence; webReasons: string[] };
    let scored: Scored[];
    if (webPresence === "none_or_weak") {
      scored = await mapWithConcurrency(businesses, 8, async (b) => {
        if (!b.websiteUrl) {
          return { ...b, webStatus: "none" as WebPresence, webReasons: [] };
        }
        const assessment = await assessWebsite(b.websiteUrl);
        return { ...b, webStatus: assessment.status, webReasons: assessment.reasons };
      });
      scored = scored.filter((b) => b.webStatus !== "good");
    } else {
      scored = businesses.map((b) => ({
        ...b,
        webStatus: (b.websiteUrl ? "good" : "none") as WebPresence,
        webReasons: [],
      }));
    }

    return Response.json({ businesses: scored, count: scored.length, resolvedRadius: radius, categories, webPresence, minReviews });
  } catch (error) {
    if (error instanceof GooglePlacesError) {
      return jsonError(error.message, 502);
    }
    console.error(error);
    return jsonError("Internal server error", 500);
  }
}
