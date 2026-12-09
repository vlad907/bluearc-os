"use client";

import Link from "next/link";
import React, { FormEvent, useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/layout/PageHeader";
import WorkspaceSelector from "@/components/workspace/WorkspaceSelector";
import { useOrganization } from "@/context/OrganizationContext";
import { classNames, formatCurrency } from "@/lib/utils";
import { highlightedRecordClass, useHighlightedRecordId } from "@/lib/navigation/highlight";
import LeadBoard, {
  LeadPatch,
  formatNextStepDate,
  fromDateInputValue,
  getNextStepStatus,
} from "@/components/leads/LeadBoard";
import {
  LEAD_SOURCE_SUGGESTIONS,
  LEAD_STAGES,
  LEAD_STAGE_BADGES,
  LEAD_STAGE_LABELS,
  LeadStage,
} from "@/lib/leads/stages";

const leadStages = LEAD_STAGES;
const LEADS_VIEW_STORAGE_KEY = "bluearc-leads-view";

type LeadsView = "board" | "table";

type Lead = {
  id: string;
  title: string;
  companyId: string | null;
  contactId: string | null;
  company: CompanyOption | null;
  contact: ContactOption | null;
  stage: LeadStage;
  value: string | number | null;
  probability: number | null;
  source: string | null;
  expectedClose: string | null;
  nextStep: string | null;
  nextStepDate: string | null;
  metadata: Record<string, unknown> | null;
};

type CompanyOption = {
  id: string;
  name: string;
  website: string | null;
  domain: string | null;
};

type ContactOption = {
  id: string;
  firstName: string;
  lastName: string | null;
  email: string | null;
  companyId?: string | null;
};

type LeadsResponse = {
  leads?: Lead[];
  lead?: Lead;
  error?: string;
  errors?: string[];
};

type CompaniesResponse = {
  companies?: CompanyOption[];
  error?: string;
  errors?: string[];
};

type ContactsResponse = {
  contacts?: ContactOption[];
  error?: string;
  errors?: string[];
};

type LeadResearchResponse = LeadsResponse & {
  output?: {
    confidence_score?: number;
    website_summary?: {
      one_liner?: string;
    };
  };
};

type DraftResponse = LeadsResponse & {
  emailDraft?: {
    id: string;
    subject: string;
    verifierDecision: string | null;
  };
};

const stageColors: Record<LeadStage, string> = LEAD_STAGE_BADGES;

function getApiError(data: LeadsResponse, fallback: string) {
  if (data.errors?.length) {
    return data.errors.join(", ");
  }

  return data.error ?? fallback;
}

function formatLeadValue(value: Lead["value"]) {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? formatCurrency(numericValue) : String(value);
}

function formatDate(value: string | null) {
  if (!value) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

function getLeadWebsiteUrl(lead: Lead) {
  const websiteUrl = lead.metadata?.websiteUrl;
  if (typeof websiteUrl === "string") {
    return websiteUrl;
  }

  return lead.company?.website ?? lead.company?.domain ?? "";
}

function getExtractedEmails(lead: Lead) {
  const value = lead.metadata?.extractedEmails;
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function getContactName(contact: ContactOption) {
  return [contact.firstName, contact.lastName].filter(Boolean).join(" ");
}

function getLeadResearchSummary(lead: Lead) {
  const output = lead.metadata?.latestAgent1Output;

  if (!output || typeof output !== "object" || Array.isArray(output)) {
    return null;
  }

  const confidence = "confidence_score" in output && typeof output.confidence_score === "number"
    ? output.confidence_score
    : null;
  const websiteSummary = "website_summary" in output && output.website_summary && typeof output.website_summary === "object" && !Array.isArray(output.website_summary)
    ? output.website_summary
    : null;
  const oneLiner = websiteSummary && "one_liner" in websiteSummary && typeof websiteSummary.one_liner === "string"
    ? websiteSummary.one_liner
    : null;

  return { confidence, oneLiner };
}

export default function LeadsPage() {
  const { organizationId } = useOrganization();
  const highlightedId = useHighlightedRecordId();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [researchingId, setResearchingId] = useState<string | null>(null);
  const [queueingResearchId, setQueueingResearchId] = useState<string | null>(null);
  const [draftingId, setDraftingId] = useState<string | null>(null);
  const [queueingDraftId, setQueueingDraftId] = useState<string | null>(null);
  const [queueingPipelineId, setQueueingPipelineId] = useState<string | null>(null);
  const [extractingId, setExtractingId] = useState<string | null>(null);
  const [researchUrls, setResearchUrls] = useState<Record<string, string>>({});
  const [researchMessage, setResearchMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [stage, setStage] = useState<LeadStage>("new");
  const [value, setValue] = useState("");
  const [probability, setProbability] = useState("");
  const [expectedClose, setExpectedClose] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [contactId, setContactId] = useState("");
  const [source, setSource] = useState("");
  const [nextStep, setNextStep] = useState("");
  const [nextStepDate, setNextStepDate] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkRunning, setBulkRunning] = useState(false);
  const [view, setView] = useState<LeadsView>("board");
  const [savingLeadId, setSavingLeadId] = useState<string | null>(null);

  useEffect(() => {
    const storedView = window.localStorage.getItem(LEADS_VIEW_STORAGE_KEY);
    if (storedView === "board" || storedView === "table") {
      const timeoutId = window.setTimeout(() => setView(storedView), 0);
      return () => window.clearTimeout(timeoutId);
    }
  }, []);

  function changeView(nextView: LeadsView) {
    setView(nextView);
    window.localStorage.setItem(LEADS_VIEW_STORAGE_KEY, nextView);
  }

  async function handleUpdateLead(leadId: string, patch: LeadPatch) {
    if (!organizationId) {
      return false;
    }

    const previousLeads = leads;
    setSavingLeadId(leadId);
    setError(null);
    setLeads((currentLeads) => currentLeads.map((lead) => (lead.id === leadId ? { ...lead, ...patch } : lead)));

    try {
      const response = await fetch(`/api/leads/${leadId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-organization-id": organizationId,
        },
        body: JSON.stringify(patch),
      });
      const data = (await response.json()) as LeadsResponse;

      if (!response.ok || !data.lead) {
        throw new Error(getApiError(data, "Failed to update lead"));
      }

      setLeads((currentLeads) => currentLeads.map((lead) => (lead.id === leadId ? data.lead as Lead : lead)));
      return true;
    } catch (updateError) {
      setLeads(previousLeads);
      setError(updateError instanceof Error ? updateError.message : "Failed to update lead");
      return false;
    } finally {
      setSavingLeadId(null);
    }
  }

  const fetchLeads = useCallback(async () => {
    if (!organizationId) {
      setLeads([]);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/leads", {
        headers: { "x-organization-id": organizationId },
      });
      const data = (await response.json()) as LeadsResponse;

      if (!response.ok) {
        throw new Error(getApiError(data, "Failed to load leads"));
      }

      setLeads(data.leads ?? []);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "Failed to load leads");
      setLeads([]);
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  const fetchRelationshipOptions = useCallback(async () => {
    if (!organizationId) {
      setCompanies([]);
      setContacts([]);
      return;
    }

    try {
      const [companiesResponse, contactsResponse] = await Promise.all([
        fetch("/api/companies", { headers: { "x-organization-id": organizationId } }),
        fetch("/api/contacts", { headers: { "x-organization-id": organizationId } }),
      ]);

      const companiesData = (await companiesResponse.json()) as CompaniesResponse;
      const contactsData = (await contactsResponse.json()) as ContactsResponse;

      if (!companiesResponse.ok) {
        throw new Error(getApiError(companiesData, "Failed to load companies"));
      }

      if (!contactsResponse.ok) {
        throw new Error(getApiError(contactsData, "Failed to load contacts"));
      }

      setCompanies(companiesData.companies ?? []);
      setContacts(contactsData.contacts ?? []);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "Failed to load lead options");
    }
  }, [organizationId]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void fetchLeads();
      void fetchRelationshipOptions();
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [fetchLeads, fetchRelationshipOptions]);

  async function handleCreateLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!organizationId || !title.trim()) {
      return;
    }

    setSubmitting(true);
    setError(null);

    const payload: Record<string, string | number> = {
      title: title.trim(),
      stage,
    };

    if (companyId) {
      payload.companyId = companyId;
    }

    if (contactId) {
      payload.contactId = contactId;
    }

    if (value.trim()) {
      payload.value = value.trim();
    }

    if (probability.trim()) {
      payload.probability = Number(probability);
    }

    if (expectedClose) {
      payload.expectedClose = new Date(`${expectedClose}T00:00:00`).toISOString();
    }

    if (source.trim()) {
      payload.source = source.trim();
    }

    if (nextStep.trim()) {
      payload.nextStep = nextStep.trim();
    }

    const nextStepDateValue = fromDateInputValue(nextStepDate);
    if (nextStepDateValue) {
      payload.nextStepDate = nextStepDateValue;
    }

    try {
      const response = await fetch("/api/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-organization-id": organizationId,
        },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as LeadsResponse;

      if (!response.ok || !data.lead) {
        throw new Error(getApiError(data, "Failed to create lead"));
      }

      setLeads((currentLeads) => [data.lead as Lead, ...currentLeads]);
      setTitle("");
      setStage("new");
      setValue("");
      setProbability("");
      setExpectedClose("");
      setCompanyId("");
      setContactId("");
      setSource("");
      setNextStep("");
      setNextStepDate("");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Failed to create lead");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteLead(leadId: string) {
    if (!organizationId) {
      return;
    }

    setDeletingId(leadId);
    setError(null);

    try {
      const response = await fetch(`/api/leads/${leadId}`, {
        method: "DELETE",
        headers: { "x-organization-id": organizationId },
      });
      const data = (await response.json()) as LeadsResponse;

      if (!response.ok) {
        throw new Error(getApiError(data, "Failed to delete lead"));
      }

      setLeads((currentLeads) => currentLeads.filter((lead) => lead.id !== leadId));
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Failed to delete lead");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleRunResearch(lead: Lead) {
    if (!organizationId) {
      return;
    }

    const url = (researchUrls[lead.id] ?? getLeadWebsiteUrl(lead)).trim();

    if (!url) {
      setError("Enter a website URL before running research");
      return;
    }

    setResearchingId(lead.id);
    setResearchMessage(null);
    setError(null);

    try {
      const ingestResponse = await fetch(`/api/leads/${lead.id}/ingest-website`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-organization-id": organizationId,
        },
        body: JSON.stringify({ url }),
      });
      const ingestData = (await ingestResponse.json()) as LeadsResponse;

      if (!ingestResponse.ok) {
        throw new Error(getApiError(ingestData, "Failed to ingest website"));
      }

      const agentResponse = await fetch(`/api/leads/${lead.id}/run-agent1`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-organization-id": organizationId,
        },
        body: JSON.stringify({}),
      });
      const agentData = (await agentResponse.json()) as LeadResearchResponse;

      if (!agentResponse.ok || !agentData.lead) {
        throw new Error(getApiError(agentData, "Failed to run Agent 1 research"));
      }

      setLeads((currentLeads) => currentLeads.map((currentLead) => (
        currentLead.id === lead.id ? agentData.lead as Lead : currentLead
      )));
      setResearchUrls((currentUrls) => ({ ...currentUrls, [lead.id]: url }));
      setResearchMessage(`Agent 1 research complete for ${agentData.lead.title}.`);
    } catch (researchError) {
      setError(researchError instanceof Error ? researchError.message : "Failed to run research");
    } finally {
      setResearchingId(null);
    }
  }

  async function handleQueueResearch(lead: Lead) {
    if (!organizationId) {
      return;
    }

    const url = (researchUrls[lead.id] ?? getLeadWebsiteUrl(lead)).trim();

    if (!url) {
      setError("Enter a website URL before queueing research");
      return;
    }

    setQueueingResearchId(lead.id);
    setResearchMessage(null);
    setError(null);

    try {
      const response = await fetch("/api/agent-jobs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-organization-id": organizationId,
        },
        body: JSON.stringify({
          type: "lead_research_website",
          entityType: "lead",
          entityId: lead.id,
          url,
        }),
      });
      const payload = (await response.json()) as LeadsResponse;

      if (!response.ok) {
        throw new Error(getApiError(payload, "Failed to queue research job"));
      }

      setResearchUrls((currentUrls) => ({ ...currentUrls, [lead.id]: url }));
      setResearchMessage("Website research queued. Process it from Automation when ready.");
    } catch (queueError) {
      setError(queueError instanceof Error ? queueError.message : "Failed to queue research job");
    } finally {
      setQueueingResearchId(null);
    }
  }

  async function handleGenerateDraft(lead: Lead) {
    if (!organizationId) {
      return;
    }

    setDraftingId(lead.id);
    setResearchMessage(null);
    setError(null);

    try {
      const response = await fetch(`/api/leads/${lead.id}/generate-draft`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-organization-id": organizationId,
        },
        body: JSON.stringify({ mode: getLeadResearchSummary(lead) ? "signal" : "soft" }),
      });
      const payload = (await response.json()) as DraftResponse;

      if (!response.ok || !payload.emailDraft) {
        throw new Error(getApiError(payload, "Failed to generate draft"));
      }

      setResearchMessage(`Draft ready for review: ${payload.emailDraft.subject}`);
    } catch (draftError) {
      setError(draftError instanceof Error ? draftError.message : "Failed to generate draft");
    } finally {
      setDraftingId(null);
    }
  }

  function toggleSelected(leadId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(leadId)) {
        next.delete(leadId);
      } else {
        next.add(leadId);
      }
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedIds((current) => (current.size === leads.length ? new Set() : new Set(leads.map((lead) => lead.id))));
  }

  // Run the full research -> draft -> verify pipeline across the selected leads,
  // one at a time to stay within provider rate limits. Research runs when a
  // website URL is known; otherwise the lead is drafted in soft mode.
  async function runFullPipeline() {
    if (!organizationId || selectedIds.size === 0) {
      return;
    }

    const targets = leads.filter((lead) => selectedIds.has(lead.id));
    const headers = { "Content-Type": "application/json", "x-organization-id": organizationId };
    let researched = 0;
    let drafted = 0;
    const failures: string[] = [];

    setBulkRunning(true);
    setError(null);
    setResearchMessage(`Running pipeline on ${targets.length} lead${targets.length === 1 ? "" : "s"}…`);

    for (const lead of targets) {
      const url = (researchUrls[lead.id] ?? getLeadWebsiteUrl(lead)).trim();
      try {
        if (url) {
          const ingest = await fetch(`/api/leads/${lead.id}/ingest-website`, { method: "POST", headers, body: JSON.stringify({ url }) });
          if (!ingest.ok) {
            throw new Error(getApiError((await ingest.json()) as LeadsResponse, "Website ingest failed"));
          }
          const agent1 = await fetch(`/api/leads/${lead.id}/run-agent1`, { method: "POST", headers, body: "{}" });
          if (!agent1.ok) {
            throw new Error(getApiError((await agent1.json()) as LeadResearchResponse, "Agent 1 failed"));
          }
          researched += 1;
        }

        const hasResearch = Boolean(url) || Boolean(getLeadResearchSummary(lead));
        const draft = await fetch(`/api/leads/${lead.id}/generate-draft`, {
          method: "POST",
          headers,
          body: JSON.stringify({ mode: hasResearch ? "signal" : "soft" }),
        });
        if (!draft.ok) {
          throw new Error(getApiError((await draft.json()) as DraftResponse, "Draft generation failed"));
        }
        drafted += 1;
      } catch (pipelineError) {
        failures.push(`${lead.title}: ${pipelineError instanceof Error ? pipelineError.message : "failed"}`);
      }
    }

    await fetchLeads();
    setSelectedIds(new Set());
    setBulkRunning(false);
    setResearchMessage(`Pipeline complete: researched ${researched}, drafted ${drafted} of ${targets.length} selected${failures.length ? `, ${failures.length} failed` : ""}.`);
    if (failures.length) {
      setError(failures.join(" · "));
    }
  }

  async function handleQueueDraft(lead: Lead) {
    if (!organizationId) {
      return;
    }

    setQueueingDraftId(lead.id);
    setResearchMessage(null);
    setError(null);

    try {
      const response = await fetch("/api/agent-jobs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-organization-id": organizationId,
        },
        body: JSON.stringify({
          type: "lead_generate_draft",
          entityType: "lead",
          entityId: lead.id,
          mode: getLeadResearchSummary(lead) ? "signal" : "soft",
        }),
      });
      const payload = (await response.json()) as LeadsResponse;

      if (!response.ok) {
        throw new Error(getApiError(payload, "Failed to queue draft job"));
      }

      setResearchMessage("Draft generation queued. Process it from Automation when ready.");
    } catch (queueError) {
      setError(queueError instanceof Error ? queueError.message : "Failed to queue draft job");
    } finally {
      setQueueingDraftId(null);
    }
  }

  async function handleQueuePipeline(lead: Lead) {
    if (!organizationId) {
      return;
    }

    const url = (researchUrls[lead.id] ?? getLeadWebsiteUrl(lead)).trim();

    if (!url) {
      setError("Enter a website URL before queueing the pipeline");
      return;
    }

    setQueueingPipelineId(lead.id);
    setResearchMessage(null);
    setError(null);

    try {
      const response = await fetch("/api/agent-jobs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-organization-id": organizationId,
        },
        body: JSON.stringify({
          type: "lead_research_and_draft",
          entityType: "lead",
          entityId: lead.id,
          url,
          mode: "signal",
        }),
      });
      const payload = (await response.json()) as LeadsResponse;

      if (!response.ok) {
        throw new Error(getApiError(payload, "Failed to queue lead pipeline job"));
      }

      setResearchUrls((currentUrls) => ({ ...currentUrls, [lead.id]: url }));
      setResearchMessage("Lead pipeline queued. Automation will research the website and generate a reviewable draft.");
    } catch (queueError) {
      setError(queueError instanceof Error ? queueError.message : "Failed to queue lead pipeline job");
    } finally {
      setQueueingPipelineId(null);
    }
  }

  async function handleExtractContacts(lead: Lead) {
    if (!organizationId) {
      return;
    }

    setExtractingId(lead.id);
    setResearchMessage(null);
    setError(null);

    try {
      const response = await fetch(`/api/leads/${lead.id}/extract-contacts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-organization-id": organizationId,
        },
        body: JSON.stringify({}),
      });
      const payload = (await response.json()) as { createdCount?: number; skippedCount?: number; error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Failed to extract contacts");
      }

      const created = payload.createdCount ?? 0;
      const skipped = payload.skippedCount ?? 0;
      setResearchMessage(
        `Created ${created} contact${created === 1 ? "" : "s"} from website research` +
          (skipped ? ` (${skipped} already existed).` : "."),
      );
      await fetchRelationshipOptions();
    } catch (extractError) {
      setError(extractError instanceof Error ? extractError.message : "Failed to extract contacts");
    } finally {
      setExtractingId(null);
    }
  }

  return (
    <div className="p-6 lg:p-8">
      <PageHeader
        title="Leads"
        description="Track and manage your sales pipeline."
        action={
          <WorkspaceSelector id="leads-workspace-id" className="w-72 max-w-full" hideLabel />
        }
      />

      <form
        onSubmit={handleCreateLead}
        className="mb-6 grid gap-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 md:grid-cols-6"
      >
        <input
          className="md:col-span-2 px-3 py-2 text-sm bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Lead title"
          required
        />
        <select
          className="px-3 py-2 text-sm bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
          value={companyId}
          onChange={(event) => {
            setCompanyId(event.target.value);
            setContactId("");
          }}
        >
          <option value="">No company</option>
          {companies.map((company) => (
            <option key={company.id} value={company.id}>
              {company.name}
            </option>
          ))}
        </select>
        <select
          className="px-3 py-2 text-sm bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
          value={contactId}
          onChange={(event) => setContactId(event.target.value)}
        >
          <option value="">No contact</option>
          {contacts
            .filter((contact) => !companyId || contact.companyId === companyId)
            .map((contact) => (
              <option key={contact.id} value={contact.id}>
                {getContactName(contact)}{contact.email ? ` · ${contact.email}` : ""}
              </option>
            ))}
        </select>
        <select
          className="px-3 py-2 text-sm bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
          value={stage}
          onChange={(event) => setStage(event.target.value as LeadStage)}
        >
          {leadStages.map((leadStage) => (
            <option key={leadStage} value={leadStage}>
              {LEAD_STAGE_LABELS[leadStage]}
            </option>
          ))}
        </select>
        <input
          className="px-3 py-2 text-sm bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          inputMode="decimal"
          placeholder="Value"
        />
        <input
          className="px-3 py-2 text-sm bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
          value={probability}
          onChange={(event) => setProbability(event.target.value)}
          type="number"
          min="0"
          max="100"
          placeholder="Probability"
        />
        <input
          className="px-3 py-2 text-sm bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
          value={source}
          onChange={(event) => setSource(event.target.value)}
          list="lead-source-suggestions"
          placeholder="Source"
        />
        <datalist id="lead-source-suggestions">
          {LEAD_SOURCE_SUGGESTIONS.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
        <input
          className="md:col-span-2 px-3 py-2 text-sm bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
          value={nextStep}
          onChange={(event) => setNextStep(event.target.value)}
          placeholder="Next step, e.g. Book assessment"
        />
        <label className="md:col-span-2 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <span className="whitespace-nowrap">Next step date</span>
          <input
            className="min-w-0 flex-1 px-3 py-2 text-sm bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
            value={nextStepDate}
            onChange={(event) => setNextStepDate(event.target.value)}
            type="date"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3 md:col-span-6">
          <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <span className="whitespace-nowrap">Expected close</span>
            <input
              className="min-w-0 flex-1 px-3 py-2 text-sm bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
              value={expectedClose}
              onChange={(event) => setExpectedClose(event.target.value)}
              type="date"
            />
          </label>
          <button
            className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
            disabled={!organizationId || !title.trim() || submitting}
            type="submit"
          >
            {submitting ? "Adding..." : "+ Add Lead"}
          </button>
        </div>
      </form>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {researchMessage && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
          {researchMessage}
        </div>
      )}

      {organizationId && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900" role="tablist" aria-label="Leads view">
            {(["board", "table"] as const).map((option) => (
              <button
                key={option}
                aria-selected={view === option}
                className={classNames(
                  "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  view === option
                    ? "bg-indigo-600 text-white"
                    : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800",
                )}
                onClick={() => changeView(option)}
                role="tab"
                type="button"
              >
                {option === "board" ? "Board" : "Table"}
              </button>
            ))}
          </div>
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {leads.filter((lead) => getNextStepStatus(lead) === "overdue").length} overdue ·{" "}
            {leads.filter((lead) => getNextStepStatus(lead) === "missing").length} open without a next step
          </span>
        </div>
      )}

      {organizationId && view === "board" && (
        loading ? (
          <div className="rounded-xl border border-gray-200 bg-white px-5 py-8 text-center text-sm text-gray-500 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400">
            Loading leads...
          </div>
        ) : (
          <LeadBoard leads={leads} savingId={savingLeadId} onUpdate={handleUpdateLead} />
        )
      )}

      {organizationId && view === "table" && leads.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900">
          <button
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={selectedIds.size === 0 || bulkRunning}
            onClick={() => void runFullPipeline()}
            type="button"
          >
            {bulkRunning ? "Running pipeline…" : `Run Full Pipeline${selectedIds.size ? ` (${selectedIds.size})` : ""}`}
          </button>
          <button
            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
            disabled={bulkRunning}
            onClick={toggleSelectAll}
            type="button"
          >
            {selectedIds.size === leads.length ? "Clear selection" : "Select all"}
          </button>
          <span className="text-sm text-gray-500 dark:text-gray-400">
            Research (where a website is known) → draft → verify, for each selected lead.
          </span>
        </div>
      )}

      {(!organizationId || view === "table") && (
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/50">
                <th className="w-10 px-5 py-3.5">
                  <input
                    type="checkbox"
                    aria-label="Select all leads"
                    checked={leads.length > 0 && selectedIds.size === leads.length}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-900 dark:text-white">Deal</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-900 dark:text-white">Account</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-900 dark:text-white">Stage</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-900 dark:text-white">Next Step</th>
                <th className="text-right px-5 py-3.5 font-semibold text-gray-900 dark:text-white">Value</th>
                <th className="text-center px-5 py-3.5 font-semibold text-gray-900 dark:text-white">Probability</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-900 dark:text-white">Expected Close</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-900 dark:text-white">Research</th>
                <th className="text-right px-5 py-3.5 font-semibold text-gray-900 dark:text-white">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {!organizationId && (
                <tr>
                  <td className="px-5 py-8 text-center text-gray-500 dark:text-gray-400" colSpan={10}>
                    Enter an organization ID to load leads.
                  </td>
                </tr>
              )}
              {organizationId && loading && (
                <tr>
                  <td className="px-5 py-8 text-center text-gray-500 dark:text-gray-400" colSpan={10}>
                    Loading leads...
                  </td>
                </tr>
              )}
              {organizationId && !loading && leads.length === 0 && (
                <tr>
                  <td className="px-5 py-8 text-center text-gray-500 dark:text-gray-400" colSpan={10}>
                    No leads yet.
                  </td>
                </tr>
              )}
              {organizationId && !loading && leads.map((lead) => {
                const researchSummary = getLeadResearchSummary(lead);
                const websiteUrl = researchUrls[lead.id] ?? getLeadWebsiteUrl(lead);

                return (
                <tr
                  key={lead.id}
                  className={classNames(
                    "hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors",
                    highlightedRecordClass(lead.id, highlightedId),
                  )}
                >
                  <td className="px-5 py-4">
                    <input
                      type="checkbox"
                      aria-label={`Select ${lead.title}`}
                      checked={selectedIds.has(lead.id)}
                      onChange={() => toggleSelected(lead.id)}
                    />
                  </td>
                  <td className="px-5 py-4 font-medium text-gray-900 dark:text-white">
                    <Link href={`/leads/${lead.id}`} className="hover:text-indigo-600 hover:underline dark:hover:text-indigo-400">
                      {lead.title}
                    </Link>
                    {researchSummary?.oneLiner && (
                      <div className="mt-1 max-w-xs truncate text-xs font-normal text-gray-500 dark:text-gray-400">
                        {researchSummary.oneLiner}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-4 text-gray-600 dark:text-gray-400">
                    <div className="font-medium text-gray-900 dark:text-white">{lead.company?.name ?? "—"}</div>
                    {lead.contact ? (
                      <div className="text-xs text-gray-500 dark:text-gray-500">
                        {getContactName(lead.contact)}{lead.contact.email ? ` · ${lead.contact.email}` : ""}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-5 py-4">
                    <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${stageColors[lead.stage]}`}>
                      {LEAD_STAGE_LABELS[lead.stage]}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-gray-600 dark:text-gray-400">
                    <div className="max-w-56 text-gray-900 dark:text-white">{lead.nextStep ?? "—"}</div>
                    {lead.nextStepDate && (
                      <div className={classNames(
                        "text-xs",
                        getNextStepStatus(lead) === "overdue" ? "font-semibold text-red-600 dark:text-red-400" : "text-gray-500 dark:text-gray-400",
                      )}>
                        {formatNextStepDate(lead.nextStepDate)}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-4 text-right font-medium text-gray-900 dark:text-white">{formatLeadValue(lead.value)}</td>
                  <td className="px-5 py-4 text-center">
                    {lead.probability === null ? (
                      <span className="text-gray-500 dark:text-gray-400">—</span>
                    ) : (
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-20 bg-gray-200 dark:bg-gray-700 rounded-full h-1.5">
                          <div className="bg-indigo-500 h-1.5 rounded-full" style={{ width: `${lead.probability}%` }} />
                        </div>
                        <span className="text-xs text-gray-500 dark:text-gray-400">{lead.probability}%</span>
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-4 text-gray-600 dark:text-gray-400">{formatDate(lead.expectedClose)}</td>
                  <td className="px-5 py-4">
                    <div className="flex min-w-72 gap-2">
                      <input
                        className="min-w-0 flex-1 px-3 py-2 text-xs bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg text-gray-900 dark:text-white"
                        value={websiteUrl}
                        onChange={(event) => setResearchUrls((currentUrls) => ({ ...currentUrls, [lead.id]: event.target.value }))}
                        placeholder="https://company.com"
                        type="url"
                      />
                      <button
                        className="whitespace-nowrap px-3 py-2 text-xs font-medium text-white bg-gray-900 rounded-lg hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
                        disabled={researchingId === lead.id}
                        onClick={() => handleRunResearch(lead)}
                        type="button"
                      >
                        {researchingId === lead.id ? "Running..." : "Ingest + Agent 1"}
                      </button>
                      <button
                        className="whitespace-nowrap rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
                        disabled={queueingResearchId === lead.id}
                        onClick={() => handleQueueResearch(lead)}
                        type="button"
                      >
                        {queueingResearchId === lead.id ? "Queueing..." : "Queue Research"}
                      </button>
                      <button
                        className="whitespace-nowrap rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
                        disabled={draftingId === lead.id}
                        onClick={() => handleGenerateDraft(lead)}
                        type="button"
                      >
                        {draftingId === lead.id ? "Drafting..." : "Agent 2/3 Draft"}
                      </button>
                      <button
                        className="whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950"
                        disabled={queueingDraftId === lead.id}
                        onClick={() => handleQueueDraft(lead)}
                        type="button"
                      >
                        {queueingDraftId === lead.id ? "Queueing..." : "Queue Draft"}
                      </button>
                      <button
                        className="whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950"
                        disabled={queueingPipelineId === lead.id}
                        onClick={() => handleQueuePipeline(lead)}
                        type="button"
                      >
                        {queueingPipelineId === lead.id ? "Queueing..." : "Queue Pipeline"}
                      </button>
                      {getExtractedEmails(lead).length > 0 && (
                        <button
                          className="whitespace-nowrap rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
                          disabled={extractingId === lead.id}
                          onClick={() => handleExtractContacts(lead)}
                          type="button"
                        >
                          {extractingId === lead.id ? "Extracting..." : `Extract ${getExtractedEmails(lead).length} Contact${getExtractedEmails(lead).length === 1 ? "" : "s"}`}
                        </button>
                      )}
                    </div>
                    {researchSummary?.confidence !== null && researchSummary?.confidence !== undefined && (
                      <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                        Confidence {Math.round(researchSummary.confidence * 100)}%
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-4 text-right">
                    <button
                      className="text-sm font-medium text-red-600 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-red-400 dark:hover:text-red-300"
                      disabled={deletingId === lead.id}
                      onClick={() => handleDeleteLead(lead.id)}
                      type="button"
                    >
                      {deletingId === lead.id ? "Deleting..." : "Delete"}
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </div>
  );
}
