/**
 * Canonical Electricity Company of Ghana (ECG) departments, executive directorates,
 * independent CISO security governance, context-aware role rules, and dashboard profiles.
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

export const ECG_EXECUTIVE_UNITS = [
  "Executive Management",
  "Information Security (CISO Office)",
  "Directorate of Technical & Grid Operations",
  "Directorate of Commercial & Customer Operations",
  "Directorate of Finance & Supply Chain",
  "Directorate of Corporate Services & Technology",
] as const

export const ECG_ALL_ORG_UNITS = [...ECG_DEPARTMENTS, ...ECG_EXECUTIVE_UNITS] as const

export type ECGDepartment = (typeof ECG_DEPARTMENTS)[number]
export type ECGExecutiveUnit = (typeof ECG_EXECUTIVE_UNITS)[number]
export type ECGOrgUnit = (typeof ECG_ALL_ORG_UNITS)[number]
export type UserRole = "employee" | "supervisor" | "hr" | "director" | "ciso" | "md" | "admin"

export const DIRECTORATE_DEPARTMENTS_MAP: Record<string, readonly ECGDepartment[]> = {
  "Directorate of Technical & Grid Operations": [
    "Engineering",
    "Operations",
    "Distribution",
    "Technical Services",
    "Health, Safety & Environment (HSE)",
  ],
  "Directorate of Commercial & Customer Operations": [
    "Metering",
    "Customer Service",
    "Commercial",
  ],
  "Directorate of Finance & Supply Chain": [
    "Finance",
    "Procurement",
  ],
  "Directorate of Corporate Services & Technology": [
    "Information Technology (IT)",
    "Human Resources",
    "Legal",
    "Administration",
  ],
}

export const DIRECTORATE_UNITS = Object.keys(DIRECTORATE_DEPARTMENTS_MAP) as readonly string[]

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

const DEPARTMENT_ALIASES: Record<string, ECGOrgUnit> = {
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
  "executive management": "Executive Management",
  executive: "Executive Management",
  "managing director": "Executive Management",
  "ciso office": "Information Security (CISO Office)",
  "information security": "Information Security (CISO Office)",
  "information security (ciso office)": "Information Security (CISO Office)",
  cybersecurity: "Information Security (CISO Office)",
  "directorate of technical & grid operations": "Directorate of Technical & Grid Operations",
  "technical & grid operations": "Directorate of Technical & Grid Operations",
  "directorate of commercial & customer operations": "Directorate of Commercial & Customer Operations",
  "commercial & customer operations": "Directorate of Commercial & Customer Operations",
  "directorate of finance & supply chain": "Directorate of Finance & Supply Chain",
  "finance & supply chain": "Directorate of Finance & Supply Chain",
  "directorate of corporate services & technology": "Directorate of Corporate Services & Technology",
  "corporate services & technology": "Directorate of Corporate Services & Technology",
}

const DEPARTMENT_JOB_TITLE_PLACEHOLDERS: Record<string, string> = {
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
  "Executive Management": "e.g., Managing Director",
  "Information Security (CISO Office)": "e.g., Chief Information Security Officer",
  "Directorate of Technical & Grid Operations": "e.g., Director, Technical & Grid Operations",
  "Directorate of Commercial & Customer Operations": "e.g., Director, Commercial & Customer Operations",
  "Directorate of Finance & Supply Chain": "e.g., Director, Finance & Supply Chain",
  "Directorate of Corporate Services & Technology": "e.g., Director, Corporate Services & Technology",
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

export function getDirectorateForDepartment(department: string | null | undefined): string {
  const norm = normalizeDepartmentName(department)
  if (!norm) return "Executive Management"
  if (norm === "Internal Audit" || norm === "Information Security (CISO Office)" || norm === "Executive Management") {
    return "Executive Management"
  }
  if (norm in DIRECTORATE_DEPARTMENTS_MAP) {
    return "Executive Management"
  }
  for (const [directorate, depts] of Object.entries(DIRECTORATE_DEPARTMENTS_MAP)) {
    if ((depts as readonly string[]).includes(norm)) {
      return directorate
    }
  }
  return "Executive Management"
}

export function getSupervisedDepartmentsForDirector(directorUnit: string | null | undefined): ECGDepartment[] {
  const norm = normalizeDepartmentName(directorUnit)
  const list = DIRECTORATE_DEPARTMENTS_MAP[norm]
  return list ? [...list] : []
}

export function getReportingSuperiorLabel(
  role: UserRole | string | null | undefined,
  department: string | null | undefined,
): string {
  const norm = normalizeDepartmentName(department) || "General"
  switch (role) {
    case "md":
      return "ECG Board of Directors"
    case "ciso":
      return "Managing Director (Independent of IT)"
    case "director":
      return "Managing Director"
    case "admin":
      return "Director of Corporate Services & Technology (Operational) · CISO (Security)"
    case "supervisor":
    case "hr": {
      if (norm === "Internal Audit") return "Managing Director (Audit Independence)"
      return getDirectorateForDepartment(norm).replace(/^Directorate of /, "Director of ")
    }
    default:
      return `${norm} Department Head`
  }
}

export function getDepartmentOptions(currentValue?: string | null, includeExecutiveUnits = true): string[] {
  const base: readonly string[] = includeExecutiveUnits ? ECG_ALL_ORG_UNITS : ECG_DEPARTMENTS
  const normalized = normalizeDepartmentName(currentValue)
  if (
    normalized &&
    normalized.toLowerCase() !== "general" &&
    !base.includes(normalized)
  ) {
    return [...base, normalized]
  }
  return [...base]
}

export function getJobTitlePlaceholder(department: string | null | undefined): string {
  const normalized = normalizeDepartmentName(department)
  return DEPARTMENT_JOB_TITLE_PLACEHOLDERS[normalized] || "e.g., Staff Officer"
}

/**
 * Context-aware role choices for a given ECG department or executive unit so conflicting pairs
 * (like Finance + HR Officer, or IT + CISO) cannot be created.
 */
export function getAvailableRolesForDepartment(
  department: string | null | undefined,
  actorIsAdmin: boolean,
): RoleOption[] {
  const normalized = normalizeDepartmentName(department)

  if (normalized === "Executive Management") {
    return actorIsAdmin
      ? [
          {
            value: "md",
            label: "Managing Director",
            helper: "Top executive portal overseeing all 4 Directorates, CISO, and Internal Audit",
          },
        ]
      : [{ value: "employee", label: "Executive Support Staff", helper: "Standard staff portal" }]
  }

  if (normalized === "Information Security (CISO Office)") {
    const opts: RoleOption[] = [
      { value: "employee", label: "Security Analyst", helper: "Standard staff attendance portal" },
    ]
    if (actorIsAdmin) {
      opts.unshift({
        value: "ciso",
        label: "Chief Information Security Officer (CISO)",
        helper: "Independent cybersecurity governance, Admin activity audit, and blockchain integrity",
      })
    }
    return opts
  }

  if (normalized in DIRECTORATE_DEPARTMENTS_MAP) {
    return actorIsAdmin
      ? [
          {
            value: "director",
            label: "Directorate Head (Director)",
            helper: `Oversees ${DIRECTORATE_DEPARTMENTS_MAP[normalized].join(", ")}`,
          },
        ]
      : [{ value: "employee", label: "Directorate Support Staff", helper: "Standard staff portal" }]
  }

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
      helper: "Platform operations & user administration (reports to Corporate Services Director; audited by CISO)",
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
  return allowed[0]?.value || "employee"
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

  if (role === "md") {
    nextDept = "Executive Management"
  } else if (role === "ciso") {
    nextDept = "Information Security (CISO Office)"
  } else if (role === "director") {
    if (!(nextDept in DIRECTORATE_DEPARTMENTS_MAP)) {
      nextDept = "Directorate of Technical & Grid Operations"
    }
  } else if (role === "admin") {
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

export function isExecutiveRole(role: string | null | undefined): boolean {
  return role === "md" || role === "ciso" || role === "director"
}

export function formatRoleLabel(role: string | null | undefined, department?: string | null): string {
  switch (role) {
    case "md":
      return "Managing Director"
    case "ciso":
      return "Chief Information Security Officer (CISO)"
    case "director":
      return "Directorate Head"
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
