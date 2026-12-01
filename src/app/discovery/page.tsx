"use client";

import React, { useMemo, useState } from "react";
import PageHeader from "@/components/layout/PageHeader";
import WorkspaceSelector from "@/components/workspace/WorkspaceSelector";
import { useOrganization } from "@/context/OrganizationContext";

type ApiPayload = {
  company?: { id: string; name: string };
  lead?: { id: string; title: string };
  task?: { id: string; title: string };
  error?: string;
  errors?: string[];
};

const sampleInput = `Acme Property Group, https://example.com/acme, Property Management, Los Angeles CA, +1-555-0100
Northstar Property Management, https://example.com/northstar, Commercial Real Estate, Irvine CA, +1-555-0142
Summit Cabling LLC, https://example.com/summit, Low Voltage Contractor, Anaheim CA, +1-555-0180`;

function getApiError(payload: ApiPayload, fallback: string) {
  if (payload.errors?.length) {
    return payload.errors.join(", ");
  }

  return payload.error ?? fallback;
}

function extractDomain(website: string) {
  if (!website.trim()) {
    return null;
  }

  try {
    return new URL(website.trim()).hostname.replace(/^www\./, "");
  } catch {
    return website.trim().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] || null;
  }
}

function parseProspectRows(rawInput: string) {
  return rawInput
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const [company = "", website = "", industry = "", location = "", phone = ""] = line
        .split(/\t|,/)
        .map((value) => value.trim());

      return {
        id: `${index}-${company}`,
        company,
        website,
        industry,
        location,
        phone,
        source: "manual_discovery",
      };
    })
    .filter((row) => row.company);
}

async function postJson(path: string, organizationId: string, body: Record<string, unknown>) {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-organization-id": organizationId,
    },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as ApiPayload;

  if (!response.ok) {
    throw new Error(getApiError(payload, `Request failed for ${path}`));
  }

  return payload;
}

type WebStatus = "none" | "social_only" | "unreachable" | "weak" | "good";

type PlaceResult = {
  id: string;
  company: string;
  website: string | null;
  businessType: string;
  location: string | null;
  phone: string | null;
  reviewCount: number | null;
  webStatus: WebStatus;
  webReasons: string[];
};

const WEB_STATUS_LABEL: Record<WebStatus, string> = {
  none: "No website",
  social_only: "Social only",
  unreachable: "Broken / down",
  weak: "Weak website",
  good: "Good website",
};

const WEB_STATUS_STYLE: Record<WebStatus, string> = {
  none: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  social_only: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
  unreachable: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
  weak: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
  good: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
};

export default function DiscoveryPage() {
  const { organizationId } = useOrganization();
  const [rawInput, setRawInput] = useState(sampleInput);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Google Places local-business discovery.
  const [placesLocation, setPlacesLocation] = useState("");
  const [placesRadiusMiles, setPlacesRadiusMiles] = useState(10);
  const [placesCategory, setPlacesCategory] = useState("");
  const [placesWebPresence, setPlacesWebPresence] = useState<"any" | "none_only" | "none_or_weak">("none_or_weak");
  const [placesMinReviews, setPlacesMinReviews] = useState(0);
  const [placesSearching, setPlacesSearching] = useState(false);
  const [placesResults, setPlacesResults] = useState<PlaceResult[]>([]);
  const [placesSelected, setPlacesSelected] = useState<Set<string>>(new Set());

  const rows = useMemo(() => parseProspectRows(rawInput), [rawInput]);
  const selectedRows = useMemo(
    () => rows.filter((row) => selectedIds.has(row.id)),
    [rows, selectedIds],
  );

  function toggleRow(rowId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(rowId)) {
        next.delete(rowId);
      } else {
        next.add(rowId);
      }
      return next;
    });
  }

  function toggleAllRows() {
    setSelectedIds((current) => {
      if (current.size === rows.length) {
        return new Set();
      }

      return new Set(rows.map((row) => row.id));
    });
  }

  async function searchPlaces() {
    if (!organizationId || !placesLocation.trim() || !placesCategory.trim()) {
      return;
    }

    setPlacesSearching(true);
    setError(null);
    setMessage(null);

    try {
      const response = await fetch("/api/discovery/places", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-organization-id": organizationId },
        body: JSON.stringify({
          organizationId,
          location: placesLocation.trim(),
          radius: Math.round(placesRadiusMiles * 1609),
          categories: placesCategory,
          webPresence: placesWebPresence,
          minReviews: placesMinReviews,
        }),
      });
      const payload = (await response.json()) as {
        businesses?: Array<{ company: string; websiteUrl: string | null; location: string | null; phone: string | null; businessType: string; reviewCount: number | null; webStatus?: WebStatus; webReasons?: string[] }>;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error ?? "Places search failed");
      }

      const businesses = payload.businesses ?? [];
      const results: PlaceResult[] = businesses.map((b, index) => ({
        id: `${index}-${b.company}`,
        company: b.company,
        website: b.websiteUrl,
        businessType: b.businessType,
        location: b.location,
        phone: b.phone,
        reviewCount: b.reviewCount,
        webStatus: b.webStatus ?? (b.websiteUrl ? "good" : "none"),
        webReasons: b.webReasons ?? [],
      }));
      setPlacesResults(results);
      setPlacesSelected(new Set(results.map((r) => r.id))); // pre-select all hits
      if (results.length === 0) {
        setMessage("No businesses matched those filters. Try a wider radius, a different category, or loosen the filters.");
      } else {
        const noSite = results.filter((r) => r.webStatus === "none").length;
        const weak = results.filter((r) => r.webStatus !== "none" && r.webStatus !== "good").length;
        setMessage(`Found ${results.length} match${results.length === 1 ? "" : "es"} — ${noSite} with no website, ${weak} with a weak one. Review and import below.`);
      }
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : "Places search failed");
    } finally {
      setPlacesSearching(false);
    }
  }

  // Create a company + lead + research task for one discovered business.
  async function importBusiness(biz: { company: string; website: string | null; industry: string; location: string | null; phone: string | null; source: string; reviewCount?: number | null; webStatus?: string }) {
    const companyPayload = await postJson("/api/companies", organizationId, {
      name: biz.company,
      relationshipType: biz.industry.toLowerCase().includes("cabling") ? "vendor" : "customer",
      domain: extractDomain(biz.website ?? ""),
      industry: biz.industry || null,
      website: biz.website || null,
      phone: biz.phone || null,
      status: "prospect",
      address: biz.location ? { raw: biz.location } : null,
      metadata: { source: biz.source, importedFrom: "discovery", webStatus: biz.webStatus ?? null, reviewCount: biz.reviewCount ?? null },
    });
    const companyId = companyPayload.company?.id;
    const leadPayload = await postJson("/api/leads", organizationId, {
      title: `${biz.company} discovery lead`,
      companyId,
      stage: "new",
      source: biz.source,
      probability: 15,
      metadata: { source: biz.source, website: biz.website || null, industry: biz.industry || null, location: biz.location || null, webStatus: biz.webStatus ?? null, reviewCount: biz.reviewCount ?? null },
    });
    await postJson("/api/tasks", organizationId, {
      title: `Research ${biz.company}`,
      description: "Imported from Discovery. Verify website, decision maker, and outreach angle.",
      status: "todo",
      priority: "medium",
      entityType: "lead",
      entityId: leadPayload.lead?.id ?? null,
      metadata: { source: biz.source },
    });
  }

  function togglePlace(id: string) {
    setPlacesSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function importSelectedPlaces() {
    const selected = placesResults.filter((r) => placesSelected.has(r.id));
    if (!organizationId || selected.length === 0) return;
    setImporting(true);
    setError(null);
    setMessage(null);
    let count = 0;
    try {
      for (const r of selected) {
        await importBusiness({
          company: r.company,
          website: r.website,
          industry: r.businessType,
          location: r.location,
          phone: r.phone,
          source: "places_discovery",
          reviewCount: r.reviewCount,
          webStatus: r.webStatus,
        });
        count += 1;
      }
      setPlacesResults((prev) => prev.filter((r) => !placesSelected.has(r.id)));
      setPlacesSelected(new Set());
      setMessage(`Imported ${count} business${count === 1 ? "" : "es"} as companies, leads, and research tasks.`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Import failed");
    } finally {
      setImporting(false);
    }
  }

  async function importSelectedRows() {
    if (!organizationId || selectedRows.length === 0) {
      return;
    }

    setImporting(true);
    setError(null);
    setMessage(null);

    let importedCount = 0;

    try {
      for (const row of selectedRows) {
        await importBusiness({
          company: row.company,
          website: row.website,
          industry: row.industry,
          location: row.location,
          phone: row.phone,
          source: row.source,
        });
        importedCount += 1;
      }

      setSelectedIds(new Set());
      setMessage(`Imported ${importedCount} prospect${importedCount === 1 ? "" : "s"} as companies, leads, and research tasks.`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Import failed");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="p-6 lg:p-8">
      <PageHeader
        title="Discovery"
        description="Ported from CRM Command: collect prospects, import them into the CRM, and create research tasks."
      />

      <div className="space-y-6">
        <div className="rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
          <div className="mb-4">
            <h3 className="font-semibold text-gray-900 dark:text-white">Find Local Businesses (weak web presence)</h3>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-500">
              Search Google Places and filter to businesses with no website or a weak one — prime leads for web/IT work.
              Requires <code className="rounded bg-gray-100 px-1 dark:bg-gray-800">GOOGLE_PLACES_API_KEY</code> on the server.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Location</label>
              <input
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                value={placesLocation}
                onChange={(event) => setPlacesLocation(event.target.value)}
                placeholder="Chico, CA  (or an address, or lat,lng)"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Category</label>
              <input
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                value={placesCategory}
                onChange={(event) => setPlacesCategory(event.target.value)}
                placeholder="plumbers, dentists, general contractor…"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Radius: {placesRadiusMiles} mi</label>
              <input
                type="range"
                min={1}
                max={31}
                value={placesRadiusMiles}
                onChange={(event) => setPlacesRadiusMiles(Number(event.target.value))}
                className="mt-2 w-full"
              />
            </div>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">Web presence</label>
              <select
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                value={placesWebPresence}
                onChange={(event) => setPlacesWebPresence(event.target.value as typeof placesWebPresence)}
              >
                <option value="none_or_weak">No website or a weak one (recommended)</option>
                <option value="none_only">No website at all</option>
                <option value="any">Any — don&apos;t filter by website</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">
                Min Google reviews (size proxy)
              </label>
              <input
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                type="number"
                min={0}
                step={5}
                value={placesMinReviews}
                onChange={(event) => setPlacesMinReviews(Math.max(0, Number(event.target.value)))}
                placeholder="e.g. 15 for established businesses"
              />
            </div>
          </div>
          <div className="mt-4">
            <button
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!organizationId || !placesLocation.trim() || !placesCategory.trim() || placesSearching}
              onClick={() => void searchPlaces()}
              type="button"
            >
              {placesSearching ? "Searching… (checking each website)" : "Search Google Places"}
            </button>
            <p className="mt-2 text-xs text-gray-400">
              Weak = no HTTPS, thin/parked page, social-only, broken, or not mobile-friendly. Reviews stand in for company
              size since Google Places does not expose employee counts.
            </p>
          </div>
        </div>

        {placesResults.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-6 py-4 dark:border-gray-800">
              <h3 className="font-semibold text-gray-900 dark:text-white">
                Weak-web-presence leads ({placesResults.length})
              </h3>
              <div className="flex items-center gap-2">
                <button
                  className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
                  onClick={() => setPlacesSelected((cur) => (cur.size === placesResults.length ? new Set() : new Set(placesResults.map((r) => r.id))))}
                  type="button"
                >
                  {placesSelected.size === placesResults.length ? "Clear" : "Select all"}
                </button>
                <button
                  className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={placesSelected.size === 0 || importing}
                  onClick={() => void importSelectedPlaces()}
                  type="button"
                >
                  {importing ? "Importing…" : `Import ${placesSelected.size || ""} selected`}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-950 dark:text-gray-500">
                  <tr>
                    <th className="w-10 px-4 py-3" />
                    <th className="px-4 py-3">Business</th>
                    <th className="px-4 py-3">Web presence</th>
                    <th className="px-4 py-3 text-right">Reviews</th>
                    <th className="px-4 py-3">Phone</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-800">
                  {placesResults.map((r) => (
                    <tr key={r.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
                      <td className="px-4 py-3">
                        <input type="checkbox" checked={placesSelected.has(r.id)} onChange={() => togglePlace(r.id)} aria-label={`Select ${r.company}`} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-900 dark:text-white">{r.company}</div>
                        <div className="text-xs text-gray-500">{[r.businessType, r.location].filter(Boolean).join(" · ") || "—"}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${WEB_STATUS_STYLE[r.webStatus]}`}>
                          {WEB_STATUS_LABEL[r.webStatus]}
                        </span>
                        {r.webReasons.length > 0 && (
                          <div className="mt-1 max-w-xs text-xs text-gray-400">{r.webReasons.join("; ")}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-gray-600 dark:text-gray-400">{r.reviewCount ?? "—"}</td>
                      <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{r.phone ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h3 className="font-semibold text-gray-900 dark:text-white">Prospect Import</h3>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-500">
                Google Places results land here, or paste your own CSV/tab rows: company, website, industry, location, phone.
              </p>
            </div>
            <WorkspaceSelector id="discovery-workspace-id" className="w-full lg:w-96" />
          </div>

          <textarea
            className="min-h-40 w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 font-mono text-sm text-gray-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500 dark:border-gray-700 dark:bg-gray-950 dark:text-white"
            value={rawInput}
            onChange={(event) => {
              setRawInput(event.target.value);
              setSelectedIds(new Set());
            }}
          />

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!organizationId || selectedRows.length === 0 || importing}
              onClick={importSelectedRows}
              type="button"
            >
              {importing ? "Importing..." : `Import ${selectedRows.length || ""} Selected`}
            </button>
            <button
              className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
              onClick={toggleAllRows}
              type="button"
            >
              {selectedIds.size === rows.length ? "Clear Selection" : "Select All"}
            </button>
            <p className="text-sm text-gray-500 dark:text-gray-500">
              {rows.length} parsed prospect{rows.length === 1 ? "" : "s"}
            </p>
          </div>

          {message && <p className="mt-3 text-sm text-emerald-600 dark:text-emerald-400">{message}</p>}
          {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>

        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
          <div className="border-b border-gray-200 px-6 py-4 dark:border-gray-800">
            <h3 className="font-semibold text-gray-900 dark:text-white">Preview</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-950 dark:text-gray-500">
                <tr>
                  <th className="w-12 px-6 py-3">Pick</th>
                  <th className="px-6 py-3">Company</th>
                  <th className="px-6 py-3">Industry</th>
                  <th className="px-6 py-3">Location</th>
                  <th className="px-6 py-3">Website</th>
                  <th className="px-6 py-3">Phone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-800">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
                    <td className="px-6 py-4">
                      <input
                        checked={selectedIds.has(row.id)}
                        onChange={() => toggleRow(row.id)}
                        type="checkbox"
                      />
                    </td>
                    <td className="px-6 py-4 font-medium text-gray-900 dark:text-white">{row.company}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{row.industry || "—"}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{row.location || "—"}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{row.website || "—"}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{row.phone || "—"}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td className="px-6 py-8 text-center text-gray-500 dark:text-gray-500" colSpan={6}>
                      Paste at least one company row to preview imports.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
