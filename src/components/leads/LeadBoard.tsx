"use client";

import Link from "next/link";
import React, { useState } from "react";
import { classNames, formatCurrency } from "@/lib/utils";
import {
  LEAD_STAGES,
  LEAD_STAGE_BADGES,
  LEAD_STAGE_LABELS,
  LeadStage,
  isOpenLeadStage,
} from "@/lib/leads/stages";

export type BoardLead = {
  id: string;
  title: string;
  stage: LeadStage;
  value: string | number | null;
  source: string | null;
  nextStep: string | null;
  nextStepDate: string | null;
  company: { name: string } | null;
  contact: { firstName: string; lastName: string | null } | null;
};

export type LeadPatch = Partial<Pick<BoardLead, "stage" | "nextStep" | "nextStepDate">>;

type LeadBoardProps = {
  leads: BoardLead[];
  savingId: string | null;
  onUpdate: (leadId: string, patch: LeadPatch) => Promise<boolean>;
};

// Dates are stored as midnight UTC for the chosen day, so read them back in UTC
// to avoid showing the day before in Pacific time.
export function toDateInputValue(value: string | null) {
  return value ? value.slice(0, 10) : "";
}

export function fromDateInputValue(value: string) {
  return value ? `${value}T00:00:00.000Z` : null;
}

function startOfTodayUtc() {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

export function getNextStepStatus(lead: Pick<BoardLead, "stage" | "nextStepDate">) {
  if (!isOpenLeadStage(lead.stage)) {
    return "closed" as const;
  }

  if (!lead.nextStepDate) {
    return "missing" as const;
  }

  const due = new Date(lead.nextStepDate).getTime();
  const today = startOfTodayUtc();

  if (due < today) {
    return "overdue" as const;
  }

  return due === today ? ("today" as const) : ("upcoming" as const);
}

export function formatNextStepDate(value: string | null) {
  if (!value) {
    return "No date";
  }

  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(value));
}

const nextStepStatusClasses = {
  overdue: "text-red-600 dark:text-red-400 font-semibold",
  today: "text-amber-600 dark:text-amber-400 font-semibold",
  upcoming: "text-gray-500 dark:text-gray-400",
  missing: "text-red-600 dark:text-red-400",
  closed: "text-gray-400 dark:text-gray-500",
};

function formatValue(value: BoardLead["value"]) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? formatCurrency(numericValue) : String(value);
}

function LeadCard({ lead, saving, onUpdate }: { lead: BoardLead; saving: boolean; onUpdate: LeadBoardProps["onUpdate"] }) {
  const [editing, setEditing] = useState(false);
  const [nextStep, setNextStep] = useState(lead.nextStep ?? "");
  const [nextStepDate, setNextStepDate] = useState(toDateInputValue(lead.nextStepDate));
  const status = getNextStepStatus(lead);
  const value = formatValue(lead.value);
  const contactName = lead.contact ? [lead.contact.firstName, lead.contact.lastName].filter(Boolean).join(" ") : null;

  async function save() {
    const saved = await onUpdate(lead.id, {
      nextStep: nextStep.trim() || null,
      nextStepDate: fromDateInputValue(nextStepDate),
    });

    if (saved) {
      setEditing(false);
    }
  }

  function startEditing() {
    setNextStep(lead.nextStep ?? "");
    setNextStepDate(toDateInputValue(lead.nextStepDate));
    setEditing(true);
  }

  return (
    <div
      draggable={!editing}
      onDragStart={(event) => {
        event.dataTransfer.setData("text/plain", lead.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      className={classNames(
        "rounded-lg border bg-white p-3 shadow-sm dark:bg-gray-950",
        status === "overdue" ? "border-red-300 dark:border-red-900" : "border-gray-200 dark:border-gray-800",
        saving ? "opacity-60" : "",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <Link href={`/leads/${lead.id}`} className="text-sm font-semibold text-gray-900 hover:text-indigo-600 hover:underline dark:text-white dark:hover:text-indigo-400">
          {lead.title}
        </Link>
        {value && <span className="whitespace-nowrap text-xs font-medium text-gray-700 dark:text-gray-300">{value}</span>}
      </div>
      {(lead.company || contactName) && (
        <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
          {[lead.company?.name, contactName].filter(Boolean).join(" · ")}
        </div>
      )}
      {lead.source && (
        <span className="mt-2 inline-block rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600 dark:bg-gray-800 dark:text-gray-300">
          {lead.source}
        </span>
      )}

      {editing ? (
        <div className="mt-3 space-y-2">
          <input
            className="w-full rounded-md border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-900 dark:border-gray-800 dark:bg-gray-900 dark:text-white"
            value={nextStep}
            onChange={(event) => setNextStep(event.target.value)}
            placeholder="Next step, e.g. Call office manager"
            autoFocus
          />
          <input
            className="w-full rounded-md border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-900 dark:border-gray-800 dark:bg-gray-900 dark:text-white"
            type="date"
            value={nextStepDate}
            onChange={(event) => setNextStepDate(event.target.value)}
            aria-label="Next step date"
          />
          <div className="flex gap-2">
            <button
              className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
              disabled={saving}
              onClick={() => void save()}
              type="button"
            >
              {saving ? "Saving..." : "Save"}
            </button>
            <button
              className="rounded-md px-3 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
              onClick={() => setEditing(false)}
              type="button"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          className="mt-3 block w-full rounded-md border border-dashed border-gray-200 px-2 py-1.5 text-left text-xs hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-gray-800 dark:hover:border-indigo-800 dark:hover:bg-indigo-950/30"
          onClick={startEditing}
          type="button"
        >
          {lead.nextStep || lead.nextStepDate ? (
            <>
              <span className="block text-gray-800 dark:text-gray-200">{lead.nextStep || "Next step"}</span>
              <span className={nextStepStatusClasses[status]}>
                {status === "overdue" ? "Overdue · " : status === "today" ? "Today · " : ""}
                {formatNextStepDate(lead.nextStepDate)}
              </span>
            </>
          ) : (
            <span className={nextStepStatusClasses[status === "closed" ? "closed" : "missing"]}>
              {status === "closed" ? "+ Add note" : "+ Set next step"}
            </span>
          )}
        </button>
      )}

      <select
        className="mt-2 w-full rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300"
        value={lead.stage}
        disabled={saving}
        onChange={(event) => void onUpdate(lead.id, { stage: event.target.value as LeadStage })}
        aria-label={`Move ${lead.title} to stage`}
      >
        {LEAD_STAGES.map((stage) => (
          <option key={stage} value={stage}>
            Move to: {LEAD_STAGE_LABELS[stage]}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function LeadBoard({ leads, savingId, onUpdate }: LeadBoardProps) {
  const [dragOverStage, setDragOverStage] = useState<LeadStage | null>(null);

  return (
    <div className="flex gap-4 overflow-x-auto pb-4">
      {LEAD_STAGES.map((stage) => {
        const stageLeads = leads
          .filter((lead) => lead.stage === stage)
          .sort((left, right) => {
            // Soonest next step first; leads with no date go to the bottom.
            const leftDate = left.nextStepDate ? new Date(left.nextStepDate).getTime() : Number.POSITIVE_INFINITY;
            const rightDate = right.nextStepDate ? new Date(right.nextStepDate).getTime() : Number.POSITIVE_INFINITY;
            return leftDate - rightDate;
          });
        const overdueCount = stageLeads.filter((lead) => getNextStepStatus(lead) === "overdue").length;

        return (
          <section
            key={stage}
            onDragOver={(event) => {
              event.preventDefault();
              setDragOverStage(stage);
            }}
            onDragLeave={() => setDragOverStage((current) => (current === stage ? null : current))}
            onDrop={(event) => {
              event.preventDefault();
              setDragOverStage(null);
              const leadId = event.dataTransfer.getData("text/plain");
              const lead = leads.find((item) => item.id === leadId);
              if (lead && lead.stage !== stage) {
                void onUpdate(leadId, { stage });
              }
            }}
            className={classNames(
              "flex w-64 shrink-0 flex-col rounded-xl border bg-gray-50 dark:bg-gray-900/60",
              dragOverStage === stage ? "border-indigo-400 dark:border-indigo-600" : "border-gray-200 dark:border-gray-800",
            )}
          >
            <header className="flex items-center justify-between border-b border-gray-200 px-3 py-2.5 dark:border-gray-800">
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${LEAD_STAGE_BADGES[stage]}`}>
                {LEAD_STAGE_LABELS[stage]}
              </span>
              <span className="text-xs text-gray-500 dark:text-gray-400">
                {stageLeads.length}
                {overdueCount > 0 && <span className="ml-1 font-semibold text-red-600 dark:text-red-400">· {overdueCount} overdue</span>}
              </span>
            </header>
            <div className="flex min-h-24 flex-col gap-2 p-2">
              {stageLeads.length === 0 && (
                <p className="px-1 py-3 text-center text-xs text-gray-400 dark:text-gray-500">Drop a lead here</p>
              )}
              {stageLeads.map((lead) => (
                <LeadCard key={lead.id} lead={lead} saving={savingId === lead.id} onUpdate={onUpdate} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
