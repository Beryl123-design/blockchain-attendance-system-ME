/**
 * Canonical Electricity Company of Ghana (ECG) departments.
 * Used consistently across profile setup, account registration, user management,
 * reports, analytics, and departmental RBAC supervision.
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
  legal: "Legal",
  administration: "Administration",
  admin: "Administration",
  hse: "Health, Safety & Environment (HSE)",
  "health, safety & environment": "Health, Safety & Environment (HSE)",
  "health, safety & environment (hse)": "Health, Safety & Environment (HSE)",
  "internal audit": "Internal Audit",
  audit: "Internal Audit",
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
  if (normalized && normalized.toLowerCase() !== "general" && !(ECG_DEPARTMENTS as readonly string[]).includes(normalized)) {
    return [...ECG_DEPARTMENTS, normalized]
  }
  return [...ECG_DEPARTMENTS]
}
