-- Add Ethereum transaction hash column to Attendance records
ALTER TABLE "Attendance"
  ADD COLUMN IF NOT EXISTS "txHash" TEXT;
