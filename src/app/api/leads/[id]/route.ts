import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { resolveWorkspace } from "@/lib/auth/workspace";
import { LEAD_STAGES } from "@/lib/leads/stages";

export const dynamic = "force-dynamic";

const leadStages = LEAD_STAGES;

const writableLeadFields = [
  "title",
  "contactId",
  "companyId",
  "stage",
  "value",
  "currency",
  "probability",
  "source",
  "assignedToId",
  "expectedClose",
  "nextStep",
  "nextStepDate",
  "metadata",
] as const;

type RouteParams = {
  params: Promise<{ id: string }>;
};

type UpdateLeadBody = {
  organizationId?: unknown;
  title?: unknown;
  contactId?: unknown;
  companyId?: unknown;
  stage?: unknown;
  value?: unknown;
  currency?: unknown;
  probability?: unknown;
  source?: unknown;
  assignedToId?: unknown;
  expectedClose?: unknown;
  nextStep?: unknown;
  nextStepDate?: unknown;
  metadata?: unknown;
};

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

async function readJsonBody(request: Request) {
  try {
    return (await request.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function resolveOrganizationId(request: NextRequest, body?: Record<string, unknown>) {
  return resolveWorkspace(request, body);
}

function isOneOf<T extends readonly string[]>(value: unknown, values: T): value is T[number] {
  return typeof value === "string" && values.includes(value as T[number]);
}

function assertOptionalString(value: unknown, field: string) {
  if (value !== undefined && value !== null && typeof value !== "string") {
    return `${field} must be a string or null`;
  }

  return null;
}

function parseOptionalDate(value: unknown, field: string, errors: string[]) {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value !== "string") {
    errors.push(`${field} must be an ISO date string or null`);
    return undefined;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    errors.push(`${field} must be a valid ISO date string or null`);
    return undefined;
  }

  return date;
}

function buildLeadData(body: UpdateLeadBody) {
  const errors: string[] = [];
  const data: Record<string, unknown> = {};

  for (const field of writableLeadFields) {
    const value = body[field];

    if (value === undefined) {
      continue;
    }

    if (field === "title") {
      if (typeof value !== "string" || !value.trim()) {
        errors.push("title must be a non-empty string");
        continue;
      }

      data.title = value.trim();
      continue;
    }

    if (field === "stage" && !isOneOf(value, leadStages)) {
      errors.push("stage is invalid");
      continue;
    }

    if (["contactId", "companyId", "currency", "source", "assignedToId"].includes(field)) {
      const error = assertOptionalString(value, field);
      if (error) {
        errors.push(error);
        continue;
      }
    }

    if (field === "value") {
      if (
        value !== null &&
        typeof value !== "string" &&
        typeof value !== "number"
      ) {
        errors.push("value must be a number, decimal string, or null");
        continue;
      }
    }

    if (field === "probability") {
      if (
        value !== null &&
        (!Number.isInteger(value) || typeof value !== "number" || value < 0 || value > 100)
      ) {
        errors.push("probability must be an integer from 0 to 100 or null");
        continue;
      }
    }

    if (field === "nextStep") {
      if (value !== null && typeof value !== "string") {
        errors.push("nextStep must be a string or null");
        continue;
      }

      data.nextStep = typeof value === "string" && value.trim() ? value.trim() : null;
      continue;
    }

    if (field === "expectedClose" || field === "nextStepDate") {
      const date = parseOptionalDate(value, field, errors);
      if (date !== undefined) {
        data[field] = date;
      }
      continue;
    }

    data[field] = value;
  }

  return { data, errors };
}

function handlePrismaError(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2025") {
      return jsonError("Lead not found", 404);
    }

    if (error.code === "P2003") {
      return jsonError("Related company or contact was not found", 400);
    }
  }

  console.error(error);
  return jsonError("Internal server error", 500);
}

export async function GET(request: NextRequest, context: RouteParams) {
  const { id } = await context.params;
  const workspace = await resolveOrganizationId(request);

  if ("error" in workspace) {
    return workspace.error;
  }

  const { organizationId } = workspace;

  try {
    const lead = await prisma.lead.findFirst({
      where: { id, organizationId, deletedAt: null },
      include: {
        company: {
          select: { id: true, name: true, website: true, domain: true, phone: true, industry: true },
        },
        contact: {
          select: { id: true, firstName: true, lastName: true, email: true, phone: true },
        },
        agentResearchRuns: {
          where: { agent: "agent1" },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
        emailDrafts: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    if (!lead) {
      return jsonError("Lead not found", 404);
    }

    return Response.json({ lead });
  } catch (error) {
    return handlePrismaError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteParams) {
  const { id } = await context.params;
  const body = await readJsonBody(request);

  if (!body) {
    return jsonError("Request body must be valid JSON", 400);
  }

  const workspace = await resolveOrganizationId(request, body);

  if ("error" in workspace) {
    return workspace.error;
  }

  const { organizationId } = workspace;

  const { data, errors } = buildLeadData(body);

  if (errors.length > 0) {
    return Response.json({ errors }, { status: 400 });
  }

  if (Object.keys(data).length === 0) {
    return jsonError("No supported fields provided", 400);
  }

  try {
    const result = await prisma.lead.updateMany({
      where: { id, organizationId, deletedAt: null },
      data,
    });

    if (result.count === 0) {
      return jsonError("Lead not found", 404);
    }

    const lead = await prisma.lead.findUnique({
      where: { id },
      include: {
        company: { select: { id: true, name: true, website: true, domain: true } },
        contact: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });

    return Response.json({ lead });
  } catch (error) {
    return handlePrismaError(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteParams) {
  const { id } = await context.params;
  const body = await readJsonBody(request);
  const workspace = await resolveOrganizationId(request, body ?? undefined);

  if ("error" in workspace) {
    return workspace.error;
  }

  const { organizationId } = workspace;

  try {
    const result = await prisma.lead.updateMany({
      where: { id, organizationId, deletedAt: null },
      data: { deletedAt: new Date() },
    });

    if (result.count === 0) {
      return jsonError("Lead not found", 404);
    }

    return Response.json({ deleted: true });
  } catch (error) {
    return handlePrismaError(error);
  }
}
