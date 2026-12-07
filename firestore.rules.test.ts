/**
 * Payload-First Security Test Specification for firestore.rules.
 * Covers all 12 adversarial ("Dirty Dozen") attack payloads from security_spec.md.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collection: string;
  docId: string;
  operation: "get" | "list" | "create" | "update" | "delete";
  actor: { uid: string; email: string; email_verified: boolean; role?: string };
  payload?: Record<string, unknown>;
  expectedResult: "PERMISSION_DENIED";
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: "Self-Assigned Admin Role on Profile Create",
    collection: "users",
    docId: "emp_1",
    operation: "create",
    actor: { uid: "emp_1", email: "emp1@example.com", email_verified: true },
    payload: { uid: "emp_1", email: "emp1@example.com", name: "Attacker", role: "admin", department: "IT", jobTitle: "Staff", status: "Active" },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 2,
    name: "Privilege Escalation via Profile Update",
    collection: "users",
    docId: "emp_1",
    operation: "update",
    actor: { uid: "emp_1", email: "emp1@example.com", email_verified: true, role: "employee" },
    payload: { role: "admin" },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 3,
    name: "Unverified Admin Email Spoofing",
    collection: "users",
    docId: "emp_2",
    operation: "get",
    actor: { uid: "spoof_1", email: "beryldanso@gmail.com", email_verified: false },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 4,
    name: "Cross-User PII Read",
    collection: "users",
    docId: "emp_2",
    operation: "get",
    actor: { uid: "emp_1", email: "emp1@example.com", email_verified: true, role: "employee" },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 5,
    name: "Shadow Field Injection on Attendance",
    collection: "attendance",
    docId: "att_1",
    operation: "create",
    actor: { uid: "emp_1", email: "emp1@example.com", email_verified: true, role: "employee" },
    payload: { userId: "emp_1", isSuperAdmin: true, status: "in" },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 6,
    name: "Forged Attendance Owner",
    collection: "attendance",
    docId: "att_2",
    operation: "create",
    actor: { uid: "emp_1", email: "emp1@example.com", email_verified: true, role: "employee" },
    payload: { userId: "emp_2", status: "in" },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 7,
    name: "Terminal State Bypass on Completed Attendance",
    collection: "attendance",
    docId: "att_completed",
    operation: "update",
    actor: { uid: "emp_1", email: "emp1@example.com", email_verified: true, role: "employee" },
    payload: { status: "in" },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 8,
    name: "Leave Request Self-Approval on Create",
    collection: "leaveRequests",
    docId: "leave_1",
    operation: "create",
    actor: { uid: "emp_1", email: "emp1@example.com", email_verified: true, role: "employee" },
    payload: { userId: "emp_1", status: "approved", reason: "Self approved vacation" },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 9,
    name: "Terminal State Bypass on Approved Leave",
    collection: "leaveRequests",
    docId: "leave_approved",
    operation: "update",
    actor: { uid: "sup_1", email: "sup@example.com", email_verified: true, role: "supervisor" },
    payload: { status: "rejected" },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 10,
    name: "Unauthorized Payroll Read by Employee",
    collection: "payrolls",
    docId: "payroll_1",
    operation: "get",
    actor: { uid: "emp_1", email: "emp1@example.com", email_verified: true, role: "employee" },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 11,
    name: "Immutable Audit Log Deletion Attempt",
    collection: "auditLogs",
    docId: "log_1",
    operation: "delete",
    actor: { uid: "admin_1", email: "beryldanso@gmail.com", email_verified: true, role: "admin" },
    expectedResult: "PERMISSION_DENIED",
  },
  {
    id: 12,
    name: "ID Poisoning and Oversized Description",
    collection: "issues",
    docId: "invalid id with spaces and $$$ " + "a".repeat(150),
    operation: "create",
    actor: { uid: "emp_1", email: "emp1@example.com", email_verified: true, role: "employee" },
    payload: { reporterId: "emp_1", description: "x".repeat(5000) },
    expectedResult: "PERMISSION_DENIED",
  },
];
