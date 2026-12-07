// Unified data types (re-exported from lib/api-client.ts).
// Legacy in-memory mock database and hardcoded credentials have been removed.
export type {
  AppUser as User,
  AttendanceRecord,
  LeaveApplication,
  IssueRecord,
  BulletinRecord as Bulletin,
  PayrollRecord,
  AuditLogRecord,
} from "@/lib/api-client"
