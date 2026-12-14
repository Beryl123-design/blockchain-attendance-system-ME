import { normalizeDepartmentName } from "@/lib/departments"
import type {
  AppUser,
  AttendanceRecord,
  LeaveApplication,
  ShiftRosterRecord,
  ShiftRosterType,
} from "@/lib/api-client"

export type ResolvedRosterCode = "M" | "A" | "N" | "F" | "S" | "OFF" | "L" | "PH"

export interface ShiftVisualMeta {
  code: ResolvedRosterCode
  label: string
  shortLabel: string
  defaultStart: string
  defaultEnd: string
  cellClass: string
  badgeClass: string
  legendSwatchClass: string
  isWorkingShift: boolean
}

export const SHIFT_TYPE_CONFIG: Record<ShiftRosterType, ShiftVisualMeta> = {
  day_office: {
    code: "M",
    label: "Morning / Day Office",
    shortLabel: "Morning",
    defaultStart: "08:00",
    defaultEnd: "17:00",
    cellClass: "bg-blue-100 text-blue-900 border-blue-300 hover:bg-blue-200",
    badgeClass: "bg-blue-50 text-steel-blue border-blue-200",
    legendSwatchClass: "bg-blue-500",
    isWorkingShift: true,
  },
  afternoon_shift: {
    code: "A",
    label: "Afternoon Shift",
    shortLabel: "Afternoon",
    defaultStart: "14:00",
    defaultEnd: "22:00",
    cellClass: "bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200",
    badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
    legendSwatchClass: "bg-amber-500",
    isWorkingShift: true,
  },
  night_shift: {
    code: "N",
    label: "Night Shift",
    shortLabel: "Night",
    defaultStart: "22:00",
    defaultEnd: "06:00",
    cellClass: "bg-indigo-100 text-indigo-900 border-indigo-300 hover:bg-indigo-200",
    badgeClass: "bg-indigo-100 text-indigo-900 border-indigo-200",
    legendSwatchClass: "bg-indigo-600",
    isWorkingShift: true,
  },
  field_duty: {
    code: "F",
    label: "Field / Substation Duty",
    shortLabel: "Field",
    defaultStart: "07:30",
    defaultEnd: "16:30",
    cellClass: "bg-teal-100 text-teal-900 border-teal-300 hover:bg-teal-200",
    badgeClass: "bg-teal-50 text-teal-900 border-teal-200",
    legendSwatchClass: "bg-teal-600",
    isWorkingShift: true,
  },
  standby_callout: {
    code: "S",
    label: "Standby / Emergency Call-Out",
    shortLabel: "Standby",
    defaultStart: "17:00",
    defaultEnd: "08:00",
    cellClass: "bg-orange-100 text-orange-900 border-orange-300 hover:bg-orange-200",
    badgeClass: "bg-orange-50 text-orange-900 border-orange-200",
    legendSwatchClass: "bg-orange-500",
    isWorkingShift: true,
  },
  off_duty: {
    code: "OFF",
    label: "Off / Rest Day",
    shortLabel: "Off",
    defaultStart: "00:00",
    defaultEnd: "00:00",
    cellClass: "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    legendSwatchClass: "bg-slate-300",
    isWorkingShift: false,
  },
}

export const OVERLAY_CODE_CONFIG: Record<"L" | "PH", ShiftVisualMeta> = {
  L: {
    code: "L",
    label: "Approved Leave",
    shortLabel: "Leave",
    defaultStart: "00:00",
    defaultEnd: "00:00",
    cellClass: "bg-yellow-100 text-yellow-900 border-yellow-300",
    badgeClass: "bg-yellow-50 text-yellow-900 border-yellow-200",
    legendSwatchClass: "bg-yellow-400",
    isWorkingShift: false,
  },
  PH: {
    code: "PH",
    label: "Ghana Public Holiday",
    shortLabel: "Public Holiday",
    defaultStart: "00:00",
    defaultEnd: "00:00",
    cellClass: "bg-purple-100 text-purple-900 border-purple-300",
    badgeClass: "bg-purple-50 text-purple-900 border-purple-200",
    legendSwatchClass: "bg-purple-500",
    isWorkingShift: false,
  },
}

/**
 * Departments whose operations run 24/7 across weekends and Ghana Public Holidays
 * (rotating shifts, substation coverage, metering dispatch, fault call-out, and HSE field oversight).
 * All other departments default to standard Mon–Fri Office schedules.
 */
const FIELD_SHIFT_DEPARTMENTS = new Set<string>([
  "Engineering",
  "Operations",
  "Distribution",
  "Technical Services",
  "Metering",
  "Customer Service",
  "Health, Safety & Environment (HSE)",
])

export function isFieldShiftDepartment(department: string | null | undefined): boolean {
  const norm = normalizeDepartmentName(department)
  return FIELD_SHIFT_DEPARTMENTS.has(norm)
}

export function getWorkScheduleProfile(department: string | null | undefined): "field_shift" | "office_mon_fri" {
  return isFieldShiftDepartment(department) ? "field_shift" : "office_mon_fri"
}

export function parseIsoDateParts(isoDate: string): { year: number; month: number; day: number; dayOfWeek: number } {
  const [yStr, mStr, dStr] = isoDate.split("-")
  const year = Number(yStr) || new Date().getFullYear()
  const month = Number(mStr) || 1
  const day = Number(dStr) || 1
  const dt = new Date(Date.UTC(year, month - 1, day))
  return { year, month, day, dayOfWeek: dt.getUTCDay() } // 0 = Sun, 6 = Sat
}

export function formatIsoDateUtc(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

export function isWeekendIso(isoDate: string): boolean {
  const { dayOfWeek } = parseIsoDateParts(isoDate)
  return dayOfWeek === 0 || dayOfWeek === 6
}

/**
 * Anonymous Gregorian Easter Sunday computation (valid for any Gregorian year).
 */
function getEasterSundayUtc(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(Date.UTC(year, month - 1, day))
}

function addDaysUtcIso(base: Date, deltaDays: number): string {
  const d = new Date(base.getTime() + deltaDays * 86400000)
  return formatIsoDateUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

/**
 * First Friday of December (Ghana Statutory Farmers' Day).
 */
function getGhanaFarmersDayIso(year: number): string {
  for (let day = 1; day <= 7; day++) {
    const dt = new Date(Date.UTC(year, 11, day))
    if (dt.getUTCDay() === 5) {
      return formatIsoDateUtc(year, 12, day)
    }
  }
  return formatIsoDateUtc(year, 12, 1)
}

// Statutory Islamic holidays observed in Ghana (Ministry of the Interior calendar 2025–2028)
const GHANA_ISLAMIC_HOLIDAYS: Record<string, string> = {
  "2025-03-31": "Eid-ul-Fitr",
  "2025-06-06": "Eid-ul-Adha",
  "2026-03-20": "Eid-ul-Fitr",
  "2026-05-27": "Eid-ul-Adha",
  "2027-03-10": "Eid-ul-Fitr",
  "2027-05-16": "Eid-ul-Adha",
  "2028-02-27": "Eid-ul-Fitr",
  "2028-05-05": "Eid-ul-Adha",
}

const holidayCacheByYear = new Map<number, Map<string, string>>()

export function getGhanaPublicHolidaysForYear(year: number): Map<string, string> {
  const cached = holidayCacheByYear.get(year)
  if (cached) return cached

  const map = new Map<string, string>([
    [formatIsoDateUtc(year, 1, 1), "New Year's Day"],
    [formatIsoDateUtc(year, 1, 7), "Constitution Day"],
    [formatIsoDateUtc(year, 3, 6), "Independence Day"],
    [formatIsoDateUtc(year, 5, 1), "May Day (Workers' Day)"],
    [formatIsoDateUtc(year, 8, 4), "Founders' Day"],
    [formatIsoDateUtc(year, 9, 21), "Kwame Nkrumah Memorial Day"],
    [getGhanaFarmersDayIso(year), "Farmers' Day"],
    [formatIsoDateUtc(year, 12, 25), "Christmas Day"],
    [formatIsoDateUtc(year, 12, 26), "Boxing Day"],
  ])

  const easter = getEasterSundayUtc(year)
  map.set(addDaysUtcIso(easter, -2), "Good Friday")
  map.set(addDaysUtcIso(easter, 1), "Easter Monday")

  for (const [iso, name] of Object.entries(GHANA_ISLAMIC_HOLIDAYS)) {
    if (iso.startsWith(`${year}-`)) {
      map.set(iso, name)
    }
  }

  holidayCacheByYear.set(year, map)
  return map
}

export function getGhanaPublicHolidayName(isoDate: string): string | null {
  const { year } = parseIsoDateParts(isoDate)
  return getGhanaPublicHolidaysForYear(year).get(isoDate) || null
}

export interface ResolvedCalendarCell {
  code: ResolvedRosterCode
  meta: ShiftVisualMeta
  source: "roster" | "leave" | "public_holiday" | "default_office" | "weekend_off" | "unscheduled_field"
  rosterEntry: ShiftRosterRecord | null
  leaveEntry: LeaveApplication | null
  holidayName: string | null
  isWeekend: boolean
  isPublicHolidayDuty: boolean // True when a staff member has a working shift scheduled on a Ghana PH
  isExpectedOnDuty: boolean
}

/**
 * Resolves the exact calendar cell and duty expectation for a single user on a given date.
 *
 * Rules aligned with ECG Accra West real-world operations:
 * 1. Approved Leave -> 'L' (Not expected on duty)
 * 2. Explicit published Shift Roster entry -> honors the published shift (M/A/N/F/S/OFF).
 *    - If a field/shift worker is rostered on a Ghana Public Holiday, their shift is preserved
 *      with `isPublicHolidayDuty: true` so holiday duty is never hidden or omitted.
 * 3. Ghana Public Holiday (no explicit shift published) -> 'PH' (Benefits office staff automatically;
 *    field staff without a published holiday shift are also not penalized).
 * 4. Saturday / Sunday (no explicit shift published) -> 'OFF' (Weekend rest for office staff;
 *    unrostered field staff are off-duty unless explicitly assigned a shift).
 * 5. Standard Mon–Fri working weekday (no explicit shift published):
 *    - Office departments -> default 'M' (08:00–17:00 Mon–Fri office schedule).
 *    - Field departments -> expected on regular weekday duty unless marked 'OFF' on the roster.
 */
export function resolveUserDaySchedule(params: {
  user: Pick<AppUser, "uid" | "id" | "department">
  isoDate: string
  rosterEntry: ShiftRosterRecord | null
  leaveEntry: LeaveApplication | null
}): ResolvedCalendarCell {
  const { user, isoDate, rosterEntry, leaveEntry } = params
  const holidayName = getGhanaPublicHolidayName(isoDate)
  const weekend = isWeekendIso(isoDate)
  const isField = isFieldShiftDepartment(user.department)

  if (leaveEntry) {
    return {
      code: "L",
      meta: OVERLAY_CODE_CONFIG.L,
      source: "leave",
      rosterEntry,
      leaveEntry,
      holidayName,
      isWeekend: weekend,
      isPublicHolidayDuty: false,
      isExpectedOnDuty: false,
    }
  }

  if (rosterEntry) {
    const meta = SHIFT_TYPE_CONFIG[rosterEntry.shiftType] || SHIFT_TYPE_CONFIG.day_office
    return {
      code: meta.code,
      meta,
      source: "roster",
      rosterEntry,
      leaveEntry: null,
      holidayName,
      isWeekend: weekend,
      isPublicHolidayDuty: Boolean(holidayName) && meta.isWorkingShift,
      isExpectedOnDuty: meta.isWorkingShift,
    }
  }

  if (holidayName) {
    return {
      code: "PH",
      meta: OVERLAY_CODE_CONFIG.PH,
      source: "public_holiday",
      rosterEntry: null,
      leaveEntry: null,
      holidayName,
      isWeekend: weekend,
      isPublicHolidayDuty: false,
      isExpectedOnDuty: false,
    }
  }

  if (weekend) {
    return {
      code: "OFF",
      meta: SHIFT_TYPE_CONFIG.off_duty,
      source: "weekend_off",
      rosterEntry: null,
      leaveEntry: null,
      holidayName: null,
      isWeekend: true,
      isPublicHolidayDuty: false,
      isExpectedOnDuty: false,
    }
  }

  // Standard Mon–Fri working weekday with no override
  return {
    code: isField ? "F" : "M",
    meta: isField ? SHIFT_TYPE_CONFIG.field_duty : SHIFT_TYPE_CONFIG.day_office,
    source: isField ? "unscheduled_field" : "default_office",
    rosterEntry: null,
    leaveEntry: null,
    holidayName: null,
    isWeekend: false,
    isPublicHolidayDuty: false,
    isExpectedOnDuty: true,
  }
}

export interface DayAttendanceSummary {
  isoDate: string
  isWeekend: boolean
  holidayName: string | null
  totalStaff: number
  expectedCount: number
  presentCount: number
  absentCount: number
  leaveCount: number
  offDutyCount: number
  publicHolidayOffCount: number
  attendanceRate: number
  presentUsers: AppUser[]
  absentUsers: AppUser[]
  leaveUsers: AppUser[]
  offOrHolidayUsers: AppUser[]
}

/**
 * Computes roster-aware, weekend-aware, and Ghana Public Holiday-aware attendance counts for a given date.
 * Eliminates false "Absent" spikes for Mon–Fri office workers on weekends and Ghana Public Holidays,
 * while strictly tracking field/shift staff whose published shift falls on a weekend or Public Holiday.
 */
export function computeDayAttendanceSummary(params: {
  users: AppUser[]
  isoDate: string
  attendanceRecords: AttendanceRecord[]
  approvedLeaves: LeaveApplication[]
  shiftRosters: ShiftRosterRecord[]
}): DayAttendanceSummary {
  const { users, isoDate, attendanceRecords, approvedLeaves, shiftRosters } = params
  const holidayName = getGhanaPublicHolidayName(isoDate)
  const weekend = isWeekendIso(isoDate)

  const presentUserIds = new Set(
    attendanceRecords.filter((r) => r.date === isoDate).map((r) => r.userId),
  )

  const leaveByUser = new Map<string, LeaveApplication>()
  for (const leave of approvedLeaves) {
    if (leave.status === "approved" && leave.startDate <= isoDate && leave.endDate >= isoDate) {
      leaveByUser.set(leave.userId, leave)
    }
  }

  const rosterByUser = new Map<string, ShiftRosterRecord>()
  for (const entry of shiftRosters) {
    if (entry.shiftDate === isoDate) {
      rosterByUser.set(entry.employeeId, entry)
    }
  }

  const presentUsers: AppUser[] = []
  const absentUsers: AppUser[] = []
  const leaveUsers: AppUser[] = []
  const offOrHolidayUsers: AppUser[] = []
  let offDutyCount = 0
  let publicHolidayOffCount = 0
  let expectedCount = 0

  for (const user of users) {
    const uid = user.uid || user.id
    const isPresent = presentUserIds.has(uid) || presentUserIds.has(user.id)
    const leaveEntry = leaveByUser.get(uid) || leaveByUser.get(user.id) || null
    const rosterEntry = rosterByUser.get(uid) || rosterByUser.get(user.id) || null

    const resolved = resolveUserDaySchedule({ user, isoDate, rosterEntry, leaveEntry })

    if (isPresent) {
      presentUsers.push(user)
      expectedCount += 1
      continue
    }

    if (leaveEntry) {
      leaveUsers.push(user)
      continue
    }

    if (resolved.isExpectedOnDuty) {
      expectedCount += 1
      absentUsers.push(user)
    } else if (resolved.code === "PH") {
      publicHolidayOffCount += 1
      offOrHolidayUsers.push(user)
    } else {
      offDutyCount += 1
      offOrHolidayUsers.push(user)
    }
  }

  const attendanceRate =
    expectedCount > 0 ? Math.round((presentUsers.length / expectedCount) * 100) : 100

  return {
    isoDate,
    isWeekend: weekend,
    holidayName,
    totalStaff: users.length,
    expectedCount,
    presentCount: presentUsers.length,
    absentCount: absentUsers.length,
    leaveCount: leaveUsers.length,
    offDutyCount,
    publicHolidayOffCount,
    attendanceRate,
    presentUsers,
    absentUsers,
    leaveUsers,
    offOrHolidayUsers,
  }
}
