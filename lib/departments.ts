/**
 * Canonical Electricity Company of Ghana (ECG) departments, context-aware role rules,
 * and department-tailored leadership dashboard configurations.
 */
export const ECG_DEPARTMENTS = [
  "Engineering",
  "Operations",
  "Distribution",
  "Technical Services",
  "Metering",
  "Information Technology (IT)",
  "Customer Service",
  "Commercial",
  "Finance",
  "Human Resources",
  "Procurement",
  "Legal",
  "Administration",
  "Health, Safety & Environment (HSE)",
  "Internal Audit",
] as const

export type ECGDepartment = (typeof ECG_DEPARTMENTS)[number]
export type UserRole = "employee" | "supervisor" | "hr" | "admin"

export type DepartmentDashboardKind =
  | "field_ops"
  | "hr"
  | "finance"
  | "hse"
  | "internal_audit"
  | "it_ops"
  | "office_ops"

export interface DepartmentDashboardProfile {
  kind: DepartmentDashboardKind
  department: string
  badgeLabel: string
  subtitle: string
  supportsFieldDispatch: boolean
  showFieldInspector: boolean
  fieldInspectorCrossDepartment: boolean
  showWorkOrders: boolean
  showSafetyChecklists: boolean
  safetyChecklistsCrossDepartment: boolean
  showITRequestsQueue: boolean
  showAuditExceptions: boolean
  isAuditIssuer: boolean
  showRequisitionsQueue: boolean
  showShiftRoster: boolean
  showPayrollReview: boolean
  showExpenseClaimsApproval: boolean
  expenseClaimsReadOnly: boolean
  showBlockchainLedger: boolean
  showIntegrityAudit: boolean
  crossDepartmentIssues: boolean
  crossDepartmentReports: boolean
  crossDepartmentActivity: boolean
}

export interface RoleOption {
  value: UserRole
  label: string
  helper?: string
}

const DEPARTMENT_ALIASES: Record<string, ECGDepartment> = {
  engineering: "Engineering",
  "electrical engineering": "Engineering",
  "mechanical engineering": "Engineering",
  "civil engineering": "Engineering",
  operations: "Operations",
  distribution: "Distribution",
  "technical services": "Technical Services",
  metering: "Metering",
  it: "Information Technology (IT)",
  "information technology": "Information Technology (IT)",
  "information technology (it)": "Information Technology (IT)",
  "customer service": "Customer Service",
  commercial: "Commercial",
  finance: "Finance",
  hr: "Human Resources",
  "human resources": "Human Resources",
  procurement: "Procurement",
  "procurement & materials": "Procurement",
  "procurement & stores": "Procurement",
  stores: "Procurement",
  legal: "Legal",
  administration: "Administration",
  admin: "Administration",
  hse: "Health, Safety & Environment (HSE)",
  "health, safety & environment": "Health, Safety & Environment (HSE)",
  "health, safety & environment (hse)": "Health, Safety & Environment (HSE)",
  "internal audit": "Internal Audit",
  audit: "Internal Audit",
}

const DEPARTMENT_JOB_TITLE_PLACEHOLDERS: Record<ECGDepartment, string> = {
  Engineering: "e.g., Electrical Engineer",
  Operations: "e.g., Grid Operations Officer",
  Distribution: "e.g., Distribution Line Supervisor",
  "Technical Services": "e.g., Substation Technician",
  Metering: "e.g., Metering & Inspections Officer",
  "Information Technology (IT)": "e.g., Systems Administrator",
  "Customer Service": "e.g., Customer Relations Officer",
  Commercial: "e.g., Revenue & Billing Officer",
  Finance: "e.g., Senior Accountant",
  "Human Resources": "e.g., HR Officer",
  Procurement: "e.g., Procurement Officer",
  Legal: "e.g., Legal Counsel",
  Administration: "e.g., Administrative Officer",
  "Health, Safety & Environment (HSE)": "e.g., Safety & Compliance Officer",
  "Internal Audit": "e.g., Internal Auditor",
}

const FIELD_OPS_DEPARTMENTS = new Set<string>([
  "Engineering",
  "Operations",
  "Distribution",
  "Technical Services",
  "Metering",
  "Customer Service",
])

export function supportsWorkOrders(department: string | null | undefined): boolean {
  const norm = normalizeDepartmentName(department)
  return FIELD_OPS_DEPARTMENTS.has(norm)
}

const OFFICE_SUBTITLES: Record<string, string> = {
  Commercial: "Commercial team attendance, departmental requisitions, shift rosters, and reporting",
  "Customer Service": "Customer service work orders, field dispatch, leave approvals, and service desk oversight",
  Procurement: "Procurement & Stores requisitions, team shift rosters, leave approvals, and reporting",
  Legal: "Legal requests & compliance reviews, team rosters, leave approvals, and oversight",
  Administration: "Administrative requisitions, shift rosters, leave approvals, and operational reporting",
}

export function normalizeDepartmentName(dept: string | null | undefined): string {
  const trimmed = (dept || "").trim()
  if (!trimmed) return ""
  const canonical = DEPARTMENT_ALIASES[trimmed.toLowerCase()]
  return canonical || trimmed
}

export function departmentsMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const normA = normalizeDepartmentName(a).toLowerCase()
  const normB = normalizeDepartmentName(b).toLowerCase()
  return Boolean(normA) && normA === normB
}

export function isUnassignedDepartment(dept: string | null | undefined): boolean {
  const norm = normalizeDepartmentName(dept).toLowerCase()
  return !norm || norm === "general"
}

export function getDepartmentOptions(currentValue?: string | null): string[] {
  const normalized = normalizeDepartmentName(currentValue)
  if (
    normalized &&
    normalized.toLowerCase() !== "general" &&
    !(ECG_DEPARTMENTS as readonly string[]).includes(normalized)
  ) {
    return [...ECG_DEPARTMENTS, normalized]
  }
  return [...ECG_DEPARTMENTS]
}

export function getJobTitlePlaceholder(department: string | null | undefined): string {
  const normalized = normalizeDepartmentName(department) as ECGDepartment
  return DEPARTMENT_JOB_TITLE_PLACEHOLDERS[normalized] || "e.g., Staff Officer"
}

/**
 * Context-aware role choices for a given ECG department so conflicting pairs
 * (like Finance + HR Officer or Engineering + System Administrator) cannot be created.
 */
export function getAvailableRolesForDepartment(
  department: string | null | undefined,
  actorIsAdmin: boolean,
): RoleOption[] {
  const normalized = normalizeDepartmentName(department)
  const options: RoleOption[] = [
    { value: "employee", label: "Employee", helper: "Standard staff attendance portal" },
    {
      value: "supervisor",
      label: "Department Head / Supervisor",
      helper:
        normalized === "Human Resources"
          ? "Opens the HR leadership portal"
          : `Opens the custom ${normalized || "department"} leadership dashboard`,
    },
  ]

  if (departmentsMatch(normalized, "Human Resources")) {
    options.push({
      value: "hr",
      label: "HR Officer",
      helper: "Workforce onboarding, leave governance, and payroll handoff",
    })
  }

  if (actorIsAdmin && departmentsMatch(normalized, "Information Technology (IT)")) {
    options.push({
      value: "admin",
      label: "System Administrator",
      helper: "Full platform, RBAC, and blockchain administration (IT only)",
    })
  }

  return options
}

/**
 * Ensures the selected role remains valid whenever the Department dropdown changes.
 */
export function resolveRoleForDepartment(
  currentRole: UserRole,
  newDepartment: string,
  actorIsAdmin: boolean,
): UserRole {
  const allowed = getAvailableRolesForDepartment(newDepartment, actorIsAdmin)
  if (allowed.some((opt) => opt.value === currentRole)) {
    return currentRole
  }
  return "employee"
}

/**
 * Aligns legacy saved user records with the canonical department + role structure
 * without losing anyone's authority or reassigning valid departments.
 */
export function normalizeUserRoleAndDepartment(
  role: UserRole,
  department: string | null | undefined,
): { role: UserRole; department: string; changed: boolean } {
  const rawDept = (department || "").trim()
  let nextDept = normalizeDepartmentName(rawDept)

  if (role === "admin") {
    if (!nextDept || nextDept.toLowerCase() === "general" || nextDept === "Administration") {
      nextDept = "Information Technology (IT)"
    }
  } else if (role === "hr") {
    if (!departmentsMatch(nextDept, "Human Resources")) {
      nextDept = "Human Resources"
    }
  } else if (!nextDept) {
    nextDept = "General"
  }

  return {
    role,
    department: nextDept,
    changed: nextDept !== rawDept,
  }
}

export function isEffectiveHR(role: string | null | undefined, department: string | null | undefined): boolean {
  if (role === "hr") return true
  return role === "supervisor" && departmentsMatch(department, "Human Resources")
}

export function formatRoleLabel(role: string | null | undefined, department?: string | null): string {
  switch (role) {
    case "admin":
      return "System Administrator"
    case "hr":
      return "HR Officer"
    case "supervisor":
      return departmentsMatch(department, "Human Resources")
        ? "HR Department Head"
        : "Department Head"
    default:
      return "Employee"
  }
}

export function getDepartmentDashboardProfile(department: string | null | undefined): DepartmentDashboardProfile {
  const dept = normalizeDepartmentName(department) || "Engineering"

  if (dept === "Human Resources") {
    return {
      kind: "hr",
      department: dept,
      badgeLabel: "HR Department Head",
      subtitle: "Workforce governance, employee onboarding, shift rosters, requisitions, and payroll administration",
      supportsFieldDispatch: false,
      showFieldInspector: false,
      fieldInspectorCrossDepartment: false,
      showWorkOrders: false,
      showSafetyChecklists: false,
      safetyChecklistsCrossDepartment: false,
      showITRequestsQueue: false,
      showAuditExceptions: true,
      isAuditIssuer: false,
      showRequisitionsQueue: true,
      showShiftRoster: true,
      showPayrollReview: true,
      showExpenseClaimsApproval: false,
      expenseClaimsReadOnly: true,
      showBlockchainLedger: false,
      showIntegrityAudit: false,
      crossDepartmentIssues: true,
      crossDepartmentReports: true,
      crossDepartmentActivity: true,
    }
  }

  if (FIELD_OPS_DEPARTMENTS.has(dept)) {
    return {
      kind: "field_ops",
      department: dept,
      badgeLabel: `Dept Head · ${dept}`,
      subtitle: `${dept} work order dispatch, PPE safety sign-offs, GPS shift verification, and team rosters`,
      supportsFieldDispatch: true,
      showFieldInspector: true,
      fieldInspectorCrossDepartment: false,
      showWorkOrders: true,
      showSafetyChecklists: true,
      safetyChecklistsCrossDepartment: false,
      showITRequestsQueue: false,
      showAuditExceptions: true,
      isAuditIssuer: false,
      showRequisitionsQueue: false,
      showShiftRoster: true,
      showPayrollReview: false,
      showExpenseClaimsApproval: false,
      expenseClaimsReadOnly: false,
      showBlockchainLedger: false,
      showIntegrityAudit: false,
      crossDepartmentIssues: false,
      crossDepartmentReports: false,
      crossDepartmentActivity: false,
    }
  }

  if (dept === "Finance") {
    return {
      kind: "finance",
      department: dept,
      badgeLabel: "Dept Head · Finance",
      subtitle: "Field allowance claims, payroll reconciliation, overtime verification, and Finance team oversight",
      supportsFieldDispatch: false,
      showFieldInspector: false,
      fieldInspectorCrossDepartment: false,
      showWorkOrders: false,
      showSafetyChecklists: false,
      safetyChecklistsCrossDepartment: false,
      showITRequestsQueue: false,
      showAuditExceptions: true,
      isAuditIssuer: false,
      showRequisitionsQueue: false,
      showShiftRoster: true,
      showPayrollReview: true,
      showExpenseClaimsApproval: true,
      expenseClaimsReadOnly: false,
      showBlockchainLedger: false,
      showIntegrityAudit: false,
      crossDepartmentIssues: false,
      crossDepartmentReports: false,
      crossDepartmentActivity: false,
    }
  }

  if (dept === "Health, Safety & Environment (HSE)") {
    return {
      kind: "hse",
      department: dept,
      badgeLabel: "Dept Head · HSE",
      subtitle: "Pre-shift PPE safety checklists, incident follow-ups, field crew GPS compliance, and HSE oversight",
      supportsFieldDispatch: true,
      showFieldInspector: true,
      fieldInspectorCrossDepartment: true,
      showWorkOrders: false,
      showSafetyChecklists: true,
      safetyChecklistsCrossDepartment: true,
      showITRequestsQueue: false,
      showAuditExceptions: true,
      isAuditIssuer: false,
      showRequisitionsQueue: false,
      showShiftRoster: true,
      showPayrollReview: false,
      showExpenseClaimsApproval: false,
      expenseClaimsReadOnly: false,
      showBlockchainLedger: false,
      showIntegrityAudit: false,
      crossDepartmentIssues: true,
      crossDepartmentReports: false,
      crossDepartmentActivity: false,
    }
  }

  if (dept === "Internal Audit") {
    return {
      kind: "internal_audit",
      department: dept,
      badgeLabel: "Dept Head · Internal Audit",
      subtitle: "Audit exception reports, compliance sign-offs, blockchain hash verification, and claim audits",
      supportsFieldDispatch: false,
      showFieldInspector: false,
      fieldInspectorCrossDepartment: false,
      showWorkOrders: false,
      showSafetyChecklists: false,
      safetyChecklistsCrossDepartment: false,
      showITRequestsQueue: false,
      showAuditExceptions: true,
      isAuditIssuer: true,
      showRequisitionsQueue: false,
      showShiftRoster: true,
      showPayrollReview: false,
      showExpenseClaimsApproval: true,
      expenseClaimsReadOnly: true,
      showBlockchainLedger: true,
      showIntegrityAudit: true,
      crossDepartmentIssues: false,
      crossDepartmentReports: true,
      crossDepartmentActivity: true,
    }
  }

  if (dept === "Information Technology (IT)") {
    return {
      kind: "it_ops",
      department: dept,
      badgeLabel: "Dept Head · IT",
      subtitle: "Equipment & asset provisioning, access requests, blockchain registry status, and IT support oversight",
      supportsFieldDispatch: false,
      showFieldInspector: false,
      fieldInspectorCrossDepartment: false,
      showWorkOrders: false,
      showSafetyChecklists: false,
      safetyChecklistsCrossDepartment: false,
      showITRequestsQueue: true,
      showAuditExceptions: true,
      isAuditIssuer: false,
      showRequisitionsQueue: false,
      showShiftRoster: true,
      showPayrollReview: false,
      showExpenseClaimsApproval: false,
      expenseClaimsReadOnly: false,
      showBlockchainLedger: true,
      showIntegrityAudit: false,
      crossDepartmentIssues: false,
      crossDepartmentReports: false,
      crossDepartmentActivity: false,
    }
  }

  return {
    kind: "office_ops",
    department: dept,
    badgeLabel: `Dept Head · ${dept}`,
    subtitle: OFFICE_SUBTITLES[dept] || `${dept} requisitions, shift rosters, leave approvals, and departmental reports`,
    supportsFieldDispatch: false,
    showFieldInspector: false,
    fieldInspectorCrossDepartment: false,
    showWorkOrders: false,
    showSafetyChecklists: false,
    safetyChecklistsCrossDepartment: false,
    showITRequestsQueue: false,
    showAuditExceptions: true,
    isAuditIssuer: false,
    showRequisitionsQueue: true,
    showShiftRoster: true,
    showPayrollReview: false,
    showExpenseClaimsApproval: false,
    expenseClaimsReadOnly: false,
    showBlockchainLedger: false,
    showIntegrityAudit: false,
    crossDepartmentIssues: false,
    crossDepartmentReports: false,
    crossDepartmentActivity: false,
  }
}
