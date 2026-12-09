// Adds Blue Arc's current open leads to a workspace's pipeline.
//
//   node scripts/seed-pipeline.mjs                    # if there is only one workspace
//   node scripts/seed-pipeline.mjs --workspace <slug> # pick a workspace by slug
//
// Safe to run more than once: leads are matched by title and updated in place.
// Placeholder names (the second dental office) can be renamed in the app.
import fs from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }

  if (!fs.existsSync(".env")) {
    return undefined;
  }

  const match = fs.readFileSync(".env", "utf8").match(/^DATABASE_URL=(.*)$/m);
  return match?.[1]?.trim().replace(/^['"]|['"]$/g, "");
}

function readArg(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

const databaseUrl = loadDatabaseUrl();

if (!databaseUrl || !/^postgres(ql)?:\/\//.test(databaseUrl)) {
  throw new Error("DATABASE_URL must be set to a PostgreSQL connection string.");
}

const prisma = new PrismaClient({ adapter: new PrismaPg(databaseUrl) });

const day = (isoDate) => new Date(`${isoDate}T00:00:00.000Z`);

const CURRENT_LEADS = [
  {
    company: { name: "Dental office #2 (rename me)", industry: "Dental" },
    lead: {
      title: "Dental office #2: managed IT",
      stage: "contacted",
      nextStep: "Follow up and book the free security/HIPAA assessment",
      nextStepDate: day("2026-12-15"),
      metadata: { seededBy: "seed-pipeline" },
    },
  },
  {
    company: { name: "Culligan", industry: "Water treatment" },
    lead: {
      title: "Culligan: large project",
      stage: "assessment_done",
      nextStep: "Restart scoping and schedule the project for January",
      nextStepDate: day("2027-01-05"),
      metadata: { seededBy: "seed-pipeline", note: "Pushed to January while vlad is off in December." },
    },
  },
  {
    company: { name: "ServiceTitan client (rename me)", industry: "Field service" },
    lead: {
      title: "ServiceTitan client: managed IT",
      stage: "proposal_sent",
      nextStep: "Get the agreement signed",
      nextStepDate: day("2027-01-05"),
      metadata: { seededBy: "seed-pipeline", note: "Expected to sign early January." },
    },
  },
];

async function resolveOrganization() {
  const slug = readArg("--workspace");

  if (slug) {
    const organization = await prisma.organization.findUnique({ where: { slug } });
    if (!organization) {
      throw new Error(`No workspace with slug "${slug}".`);
    }
    return organization;
  }

  const organizations = await prisma.organization.findMany({ select: { id: true, slug: true, name: true } });

  if (organizations.length === 1) {
    return organizations[0];
  }

  const list = organizations.map((organization) => `  ${organization.slug} (${organization.name})`).join("\n");
  throw new Error(`Found ${organizations.length} workspaces. Pass --workspace <slug>:\n${list}`);
}

async function main() {
  const organization = await resolveOrganization();

  for (const { company: companyData, lead: leadData } of CURRENT_LEADS) {
    const existingCompany = await prisma.company.findFirst({
      where: { organizationId: organization.id, name: companyData.name, deletedAt: null },
    });
    const company = existingCompany
      ?? await prisma.company.create({
        data: {
          organizationId: organization.id,
          relationshipType: "customer",
          status: "prospect",
          ...companyData,
        },
      });

    const existingLead = await prisma.lead.findFirst({
      where: { organizationId: organization.id, title: leadData.title, deletedAt: null },
    });

    if (existingLead) {
      await prisma.lead.update({ where: { id: existingLead.id }, data: { companyId: company.id, ...leadData } });
      console.log(`Updated lead: ${leadData.title}`);
    } else {
      await prisma.lead.create({ data: { organizationId: organization.id, companyId: company.id, ...leadData } });
      console.log(`Added lead: ${leadData.title}`);
    }
  }

  console.log(`Pipeline seeded for workspace ${organization.slug}.`);
}

main()
  .catch((error) => {
    console.error(error.message ?? error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
