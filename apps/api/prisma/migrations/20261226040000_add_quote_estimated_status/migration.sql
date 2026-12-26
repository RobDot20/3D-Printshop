-- Add ESTIMATED status for two-stage hybrid quoting (instant geometry estimate -> deferred slice)
ALTER TYPE "QuoteStatus" ADD VALUE IF NOT EXISTS 'ESTIMATED' BEFORE 'QUEUED';
