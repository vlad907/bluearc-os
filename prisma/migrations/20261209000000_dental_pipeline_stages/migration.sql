-- Replace the bid-style lead stages with the assessment-led sales funnel and
-- add next-step tracking to leads.
--
-- Existing rows are mapped:
--   evaluating -> contacted
--   bidding    -> assessment_done
--   submitted  -> proposal_sent
--   new / won / lost are unchanged.

CREATE TYPE "LeadStage_new" AS ENUM (
  'new',
  'contacted',
  'assessment_booked',
  'assessment_done',
  'proposal_sent',
  'won',
  'lost'
);

ALTER TABLE "leads" ALTER COLUMN "stage" DROP DEFAULT;

ALTER TABLE "leads"
  ALTER COLUMN "stage" TYPE "LeadStage_new"
  USING (
    CASE "stage"::text
      WHEN 'evaluating' THEN 'contacted'
      WHEN 'bidding' THEN 'assessment_done'
      WHEN 'submitted' THEN 'proposal_sent'
      ELSE "stage"::text
    END
  )::"LeadStage_new";

DROP TYPE "LeadStage";
ALTER TYPE "LeadStage_new" RENAME TO "LeadStage";

ALTER TABLE "leads" ALTER COLUMN "stage" SET DEFAULT 'new';

-- Next step tracking.
ALTER TABLE "leads" ADD COLUMN "nextStep" TEXT;
ALTER TABLE "leads" ADD COLUMN "nextStepDate" TIMESTAMP(3);

CREATE INDEX "leads_nextStepDate_idx" ON "leads"("nextStepDate");
