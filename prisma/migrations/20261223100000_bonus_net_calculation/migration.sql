-- Net amount of a bonus calculated from the job's tax card. Existing bonuses keep their
-- typed net: a NULL deductionsSource counts as typed.
ALTER TABLE "Bonus" ADD COLUMN "deductionsSource" TEXT,
ADD COLUMN "includePension" BOOLEAN NOT NULL DEFAULT false;
