-- ============================================================
-- AdLab OSS — Full SQL Schema
-- Run this in Supabase SQL Editor
-- ============================================================

-- ENUMS
CREATE TYPE "Platform" AS ENUM ('META', 'GOOGLE', 'MOCK');
CREATE TYPE "AssetType" AS ENUM ('IMAGE', 'VIDEO', 'CAROUSEL', 'COPY');
CREATE TYPE "VariantDimension" AS ENUM ('COPY', 'VISUAL_BRIEF', 'AUDIENCE_ANGLE', 'CTA', 'TONE');
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'RUNNING', 'PAUSED', 'COMPLETED', 'ARCHIVED');
CREATE TYPE "VariantStatus" AS ENUM ('PENDING', 'ACTIVE', 'PAUSED', 'WINNER', 'LOSER');
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCESS', 'FAILED');

-- WORKSPACE
CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);

-- API KEY
CREATE TABLE "ApiKey" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "workspaceId" TEXT NOT NULL,
    "platform" "Platform" NOT NULL,
    "keyHash" TEXT NOT NULL,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ApiKey_workspaceId_platform_key" UNIQUE ("workspaceId", "platform"),
    CONSTRAINT "ApiKey_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE
);

-- CAMPAIGN
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "budget" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "platform" "Platform" NOT NULL DEFAULT 'META',
    "dryRun" BOOLEAN NOT NULL DEFAULT true,
    "testWindowHrs" INTEGER NOT NULL DEFAULT 72,
    "minImpressions" INTEGER NOT NULL DEFAULT 1000,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Campaign_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE
);

-- CREATIVE
CREATE TABLE "Creative" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "campaignId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "assetType" "AssetType" NOT NULL,
    "mimeType" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "durationSec" DOUBLE PRECISION,
    "copyText" TEXT,
    "ctaText" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Creative_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Creative_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE
);

-- VARIANT
CREATE TABLE "Variant" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "campaignId" TEXT NOT NULL,
    "creativeId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "dimension" "VariantDimension" NOT NULL,
    "isControl" BOOLEAN NOT NULL DEFAULT false,
    "status" "VariantStatus" NOT NULL DEFAULT 'PENDING',
    "generatedCopy" TEXT,
    "generatedCta" TEXT,
    "generatedVisualBrief" TEXT,
    "audienceAngle" TEXT,
    "toneDescription" TEXT,
    "claudePrompt" TEXT,
    "claudeModel" TEXT,
    "platformAdId" TEXT,
    "platformAdsetId" TEXT,
    "platformCreativeId" TEXT,
    "platform" "Platform",
    "budgetShare" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "launchedAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    CONSTRAINT "Variant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Variant_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE,
    CONSTRAINT "Variant_creativeId_fkey" FOREIGN KEY ("creativeId") REFERENCES "Creative"("id") ON DELETE CASCADE
);

-- METRIC
CREATE TABLE "Metric" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "variantId" TEXT NOT NULL,
    "platform" "Platform" NOT NULL,
    "pulledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "impressions" INTEGER NOT NULL,
    "clicks" INTEGER NOT NULL,
    "spend" DOUBLE PRECISION NOT NULL,
    "conversions" INTEGER NOT NULL,
    "reach" INTEGER,
    "frequency" DOUBLE PRECISION,
    "ctr" DOUBLE PRECISION NOT NULL,
    "cpm" DOUBLE PRECISION NOT NULL,
    "cpc" DOUBLE PRECISION,
    "roas" DOUBLE PRECISION,
    "convRate" DOUBLE PRECISION,
    "qualityScore" INTEGER,
    "relevanceScore" INTEGER,
    "videoViews" INTEGER,
    "videoCompRate" DOUBLE PRECISION,
    CONSTRAINT "Metric_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Metric_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE CASCADE
);

CREATE INDEX "Metric_variantId_pulledAt_idx" ON "Metric"("variantId", "pulledAt");

-- METRIC SNAPSHOT
CREATE TABLE "MetricSnapshot" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "variantId" TEXT NOT NULL,
    "snapshotAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "impressions" INTEGER NOT NULL,
    "clicks" INTEGER NOT NULL,
    "spend" DOUBLE PRECISION NOT NULL,
    "ctr" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "MetricSnapshot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MetricSnapshot_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE CASCADE
);

CREATE INDEX "MetricSnapshot_variantId_snapshotAt_idx" ON "MetricSnapshot"("variantId", "snapshotAt");

-- STAT TEST
CREATE TABLE "StatTest" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "campaignId" TEXT NOT NULL,
    "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "method" TEXT NOT NULL DEFAULT 'chi_squared',
    "winnerVariantId" TEXT,
    "winnerMetric" TEXT,
    "confidenceLevel" DOUBLE PRECISION,
    "pValue" DOUBLE PRECISION,
    "liftPercent" DOUBLE PRECISION,
    "results" JSONB NOT NULL DEFAULT '{}',
    "summary" TEXT,
    CONSTRAINT "StatTest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StatTest_campaignId_key" UNIQUE ("campaignId")
);

CREATE INDEX "StatTest_campaignId_idx" ON "StatTest"("campaignId");

-- REPORT
CREATE TABLE "Report" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "campaignId" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "narrative" TEXT NOT NULL,
    "winnerLabel" TEXT,
    "exportPath" TEXT,
    CONSTRAINT "Report_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Report_campaignId_key" UNIQUE ("campaignId"),
    CONSTRAINT "Report_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE
);

-- JOB
CREATE TABLE "Job" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "campaignId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL DEFAULT '{}',
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxRetries" INTEGER NOT NULL DEFAULT 3,
    "scheduledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "Job_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Job_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE
);

CREATE INDEX "Job_status_scheduledAt_idx" ON "Job"("status", "scheduledAt");

-- SEED: Default workspace
INSERT INTO "Workspace" ("id", "name") VALUES ('default-workspace', 'AdLab Default');
