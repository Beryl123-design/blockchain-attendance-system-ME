-- Reconcile User table with missing profile, role, and timestamp columns
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "uid" TEXT,
  ADD COLUMN IF NOT EXISTS "name" TEXT NOT NULL DEFAULT 'Unknown User',
  ADD COLUMN IF NOT EXISTS "department" TEXT NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS "jobTitle" TEXT NOT NULL DEFAULT 'Staff',
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'Active',
  ADD COLUMN IF NOT EXISTS "phoneNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "address" TEXT,
  ADD COLUMN IF NOT EXISTS "emergencyContact" TEXT,
  ADD COLUMN IF NOT EXISTS "joinDate" TEXT,
  ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "User"
  ALTER COLUMN "role" SET DEFAULT 'employee',
  ALTER COLUMN "ethereumAddress" DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "User_uid_key" ON "User"("uid");
CREATE INDEX IF NOT EXISTS "User_department_idx" ON "User"("department");
CREATE INDEX IF NOT EXISTS "User_role_idx" ON "User"("role");

-- Reconcile Attendance table with checkIn, checkOut, breaks, overtime, blockchain hash, and timestamps
ALTER TABLE "Attendance"
  ALTER COLUMN "date" TYPE TEXT USING to_char("date", 'YYYY-MM-DD'),
  ALTER COLUMN "status" SET DEFAULT 'in',
  ADD COLUMN IF NOT EXISTS "checkIn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "checkOut" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "totalWorkTime" INTEGER,
  ADD COLUMN IF NOT EXISTS "totalBreakTime" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "overtime" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "breakStartTime" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "overtimeStartTime" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "blockchainHash" TEXT,
  ADD COLUMN IF NOT EXISTS "verified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "Attendance_userId_date_idx" ON "Attendance"("userId", "date");
CREATE INDEX IF NOT EXISTS "Attendance_date_idx" ON "Attendance"("date");

-- Reconcile LeaveRequest table with days, reviewer, txHash, and timestamps
ALTER TABLE "LeaveRequest"
  ALTER COLUMN "status" SET DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS "days" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "reviewComment" TEXT,
  ADD COLUMN IF NOT EXISTS "txHash" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedById" INTEGER,
  ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "LeaveRequest_userId_status_idx" ON "LeaveRequest"("userId", "status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'LeaveRequest_reviewedById_fkey'
  ) THEN
    ALTER TABLE "LeaveRequest"
      ADD CONSTRAINT "LeaveRequest_reviewedById_fkey"
      FOREIGN KEY ("reviewedById") REFERENCES "User"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Reconcile Payroll table with month, department, salary breakdown, status, processed, txHash, and timestamps
ALTER TABLE "Payroll"
  ALTER COLUMN "userId" DROP NOT NULL,
  ALTER COLUMN "date" SET DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "month" TEXT NOT NULL DEFAULT 'current',
  ADD COLUMN IF NOT EXISTS "department" TEXT NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS "basicSalary" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "overtimeAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "deductions" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "employeeCount" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS "processed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "txHash" TEXT,
  ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "Payroll_month_department_idx" ON "Payroll"("month", "department");

-- Create Issue table
CREATE TABLE IF NOT EXISTS "Issue" (
  "id" SERIAL NOT NULL,
  "title" TEXT NOT NULL,
  "issueType" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "priority" TEXT NOT NULL DEFAULT 'medium',
  "notes" TEXT NOT NULL DEFAULT '',
  "reporterId" INTEGER NOT NULL,
  "assigneeId" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "Issue_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Issue_reporterId_status_idx" ON "Issue"("reporterId", "status");

ALTER TABLE "Issue"
  ADD CONSTRAINT "Issue_reporterId_fkey"
  FOREIGN KEY ("reporterId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Issue"
  ADD CONSTRAINT "Issue_assigneeId_fkey"
  FOREIGN KEY ("assigneeId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Create Bulletin table
CREATE TABLE IF NOT EXISTS "Bulletin" (
  "id" SERIAL NOT NULL,
  "title" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'medium',
  "authorId" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "Bulletin_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Bulletin_createdAt_idx" ON "Bulletin"("createdAt");

ALTER TABLE "Bulletin"
  ADD CONSTRAINT "Bulletin_authorId_fkey"
  FOREIGN KEY ("authorId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Create AuditLog table
CREATE TABLE IF NOT EXISTS "AuditLog" (
  "id" SERIAL NOT NULL,
  "eventType" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "userId" INTEGER,
  "userEmail" TEXT,
  "userRole" TEXT,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "details" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_eventType_idx" ON "AuditLog"("eventType");

ALTER TABLE "AuditLog"
  ADD CONSTRAINT "AuditLog_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
