-- Phase 8 M5: Additive ScheduledJobRun table for worker locking/history & operational monitoring

CREATE TYPE "JobRunStatus" AS ENUM ('STARTED', 'SUCCEEDED', 'SKIPPED_LOCKED', 'FAILED');

CREATE TABLE "ScheduledJobRun" (
    "id" TEXT NOT NULL,
    "jobName" TEXT NOT NULL,
    "lockKey" TEXT NOT NULL,
    "status" "JobRunStatus" NOT NULL,
    "triggeredBy" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "actorId" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 1,
    "durationMs" INTEGER,
    "summary" JSONB,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ScheduledJobRun_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ScheduledJobRun_attemptCount_positive" CHECK ("attemptCount" > 0)
);

CREATE INDEX "ScheduledJobRun_jobName_startedAt_idx" ON "ScheduledJobRun"("jobName", "startedAt");
CREATE INDEX "ScheduledJobRun_status_startedAt_idx" ON "ScheduledJobRun"("status", "startedAt");
