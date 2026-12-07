# Firestore Security Specification

## 1. Data Invariants
1. **Single Source of Truth & Role Integrity**: Every authenticated user has a profile at `/users/{uid}`. Non-bootstrapped users can only self-register as `role: "employee"` and cannot escalate their own `role` or `status`.
2. **PII Isolation**: User profiles contain PII (`email`, `phoneNumber`, `address`, `emergencyContact`). Reads and list queries on `/users` are restricted to the profile owner or privileged staff (`admin`, `hr`, `supervisor`).
3. **Attendance Ownership & Terminal Lock**: Employees can only read, create, and update their own attendance records. Once `status == "out"`, non-admin updates are rejected.
4. **Leave Approval Terminal Lock**: Leave requests always start as `status: "pending"` by the requesting employee. Only `admin`, `hr`, or `supervisor` can transition a pending leave request to `approved` or `rejected`; once finalized, only `admin` can modify it.
5. **Issue & Bulletin Governance**: Employees can report issues (`pending`) and read their own issues. Only privileged staff can triage issues or publish bulletins; only `admin` or `hr` can delete bulletins.
6. **Payroll Restriction**: Payroll records are readable and writable exclusively by `admin` and `hr`, and finalized payrolls cannot be altered by non-admins.
7. **Immutable Audit Trail**: Audit logs can only be created with `userId == request.auth.uid` and `createdAt == request.time`; updates and deletes are unconditionally denied.
8. **Temporal Integrity & Path Hardening**: Every single-document operation validates `isValidId()` and strict string length bounds; all `createdAt` and `updatedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Self-Assigned Admin Role**: Employee creates `/users/{uid}` with `role: "admin"`.
2. **Privilege Escalation Update**: Employee updates `/users/{uid}` changing `role` from `"employee"` to `"admin"`.
3. **Unverified Admin Email Spoofing**: User with `email: "beryldanso@gmail.com"` and `email_verified: false` attempts to read `/users`.
4. **Cross-User PII Read**: Employee reads `/users/otherUserId`.
5. **Shadow Field Injection**: Employee creates `/attendance/rec1` with extra ghost field `isSuperAdmin: true`.
6. **Forged Attendance Owner**: Employee creates `/attendance/rec2` with `userId: "someoneElse"`.
7. **Terminal State Bypass (Attendance)**: Employee updates `/attendance/rec1` after `status == "out"`.
8. **Leave Self-Approval**: Employee creates `/leaveRequests/lr1` with `status: "approved"`.
9. **Terminal State Bypass (Leave)**: Supervisor modifies `/leaveRequests/lr1` after `status == "approved"`.
10. **Unauthorized Payroll Read**: Employee reads `/payrolls/p1`.
11. **Audit Log Tampering**: Admin or employee attempts `update` or `delete` on `/auditLogs/log1`.
12. **ID & Payload Poisoning**: Authenticated user creates `/issues/<200-char-invalid-id>` or injects a 5,000-character description.
