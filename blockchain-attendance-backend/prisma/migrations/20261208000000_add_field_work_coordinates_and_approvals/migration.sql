-- AlterTable
ALTER TABLE "Attendance"
ADD COLUMN "dutyMode" TEXT NOT NULL DEFAULT 'office',
ADD COLUMN "latitude" DOUBLE PRECISION,
ADD COLUMN "longitude" DOUBLE PRECISION,
ADD COLUMN "checkOutLocation" TEXT,
ADD COLUMN "checkOutLatitude" DOUBLE PRECISION,
ADD COLUMN "checkOutLongitude" DOUBLE PRECISION,
ADD COLUMN "clockOutMethod" TEXT,
ADD COLUMN "faultNote" TEXT,
ADD COLUMN "approvalStatus" TEXT NOT NULL DEFAULT 'not_required',
ADD COLUMN "approvedBy" TEXT,
ADD COLUMN "approvalComment" TEXT,
ADD COLUMN "checkOutHash" TEXT,
ADD COLUMN "checkOutTxHash" TEXT;

-- CreateIndex
CREATE INDEX "Attendance_approvalStatus_idx" ON "Attendance"("approvalStatus");
