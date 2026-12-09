// Single source of truth for the lead pipeline. The order here is the order of
// the board columns. Keep it in sync with the LeadStage enum in schema.prisma.
export const LEAD_STAGES = [
  "new",
  "contacted",
  "assessment_booked",
  "assessment_done",
  "proposal_sent",
  "won",
  "lost",
] as const;

export type LeadStage = (typeof LEAD_STAGES)[number];

// Stages that still need work. Won and lost are closed.
export const OPEN_LEAD_STAGES = [
  "new",
  "contacted",
  "assessment_booked",
  "assessment_done",
  "proposal_sent",
] as const satisfies readonly LeadStage[];

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  new: "New",
  contacted: "Contacted",
  assessment_booked: "Assessment booked",
  assessment_done: "Assessment done",
  proposal_sent: "Proposal sent",
  won: "Won",
  lost: "Lost",
};

// Badge classes for pills on cards and tables.
export const LEAD_STAGE_BADGES: Record<LeadStage, string> = {
  new: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  contacted: "bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400",
  assessment_booked: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400",
  assessment_done: "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400",
  proposal_sent: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
  won: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  lost: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
};

// Solid colors for the dashboard pipeline bars.
export const LEAD_STAGE_BAR_COLORS: Record<LeadStage, string> = {
  new: "bg-blue-500",
  contacted: "bg-sky-500",
  assessment_booked: "bg-indigo-500",
  assessment_done: "bg-violet-500",
  proposal_sent: "bg-amber-500",
  won: "bg-emerald-500",
  lost: "bg-gray-500",
};

// Suggested lead sources, matching the channels tracked in the growth plan.
// Source stays free text so anything else can still be typed in.
export const LEAD_SOURCE_SUGGESTIONS = [
  "Referral",
  "Dental supply rep",
  "Google / website",
  "Outbound call",
  "Outbound email",
  "Walk-in",
  "Event / talk",
  "Existing client",
] as const;

export function isLeadStage(value: unknown): value is LeadStage {
  return typeof value === "string" && (LEAD_STAGES as readonly string[]).includes(value);
}

export function isOpenLeadStage(stage: LeadStage) {
  return (OPEN_LEAD_STAGES as readonly string[]).includes(stage);
}
