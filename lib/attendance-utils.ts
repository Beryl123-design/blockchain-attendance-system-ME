import type { AttendanceDutyMode, SchedulePolicy } from "@/lib/api-client"

export const DEFAULT_DESIGNATED_BREAK_SECONDS = 3600

export interface ScheduleBoundaries {
  workStart: Date
  workEnd: Date
  breakStart: Date
  breakEnd: Date
  designatedBreakSeconds: number
  graceMinutes: number
}

function parseTimeOnDate(baseDate: Date, time24: string, fallbackHour: number, fallbackMinute: number): Date {
  const [hStr, mStr] = (time24 || "").split(":")
  const hours = Number(hStr)
  const minutes = Number(mStr)
  const result = new Date(baseDate)
  result.setHours(
    Number.isFinite(hours) && hours >= 0 && hours <= 23 ? hours : fallbackHour,
    Number.isFinite(minutes) && minutes >= 0 && minutes <= 59 ? minutes : fallbackMinute,
    0,
    0,
  )
  return result
}

export function formatScheduleTime12h(time24: string): string {
  const [hStr, mStr] = (time24 || "").split(":")
  const h = Number(hStr)
  if (!Number.isFinite(h)) return time24
  const suffix = h >= 12 ? "PM" : "AM"
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${(mStr || "00").padStart(2, "0")} ${suffix}`
}

export function getScheduleBoundaries(checkIn: Date, policy: SchedulePolicy): ScheduleBoundaries {
  const workStart = parseTimeOnDate(checkIn, policy.workStartTime || "08:00", 8, 0)
  const workEnd = parseTimeOnDate(checkIn, policy.workEndTime || "17:00", 17, 0)
  const breakStart = parseTimeOnDate(checkIn, policy.breakStartTime || "12:00", 12, 0)
  const breakEnd = parseTimeOnDate(checkIn, policy.breakEndTime || "13:00", 13, 0)

  const rawBreakDiff = Math.floor((breakEnd.getTime() - breakStart.getTime()) / 1000)
  const designatedBreakSeconds =
    rawBreakDiff >= 1800 && rawBreakDiff <= 7200 ? rawBreakDiff : DEFAULT_DESIGNATED_BREAK_SECONDS

  const parsedGrace = Number(policy.gracePeriod)
  const graceMinutes = Number.isFinite(parsedGrace) && parsedGrace >= 0 ? parsedGrace : 5

  return {
    workStart,
    workEnd,
    breakStart,
    breakEnd,
    designatedBreakSeconds,
    graceMinutes,
  }
}

/**
 * Returns true when a shift spans across the designated break window (default 12:00 PM – 1:00 PM)
 * so the mandatory 1-hour break is automatically subtracted if the worker didn't explicitly toggle Break.
 */
export function shiftSpansBreakPeriod(checkIn: Date, end: Date, policy: SchedulePolicy): boolean {
  const { breakStart, breakEnd } = getScheduleBoundaries(checkIn, policy)
  const startMs = checkIn.getTime()
  const endMs = end.getTime()
  if (endMs <= startMs) return false

  // Spans completely across the designated break window (e.g., 08:00 -> 17:00 across 12:00 -> 13:00)
  if (startMs <= breakStart.getTime() && endMs >= breakEnd.getTime()) {
    return true
  }

  // Also catches shifts that overlap at least 30 minutes of the designated break period and run >= 4 hours
  const overlapStart = Math.max(startMs, breakStart.getTime())
  const overlapEnd = Math.min(endMs, breakEnd.getTime())
  const overlapSeconds = Math.max(0, Math.floor((overlapEnd - overlapStart) / 1000))
  const grossSeconds = Math.floor((endMs - startMs) / 1000)
  return overlapSeconds >= 1800 && grossSeconds >= 4 * 3600
}

export interface ShiftCalculationResult {
  grossSeconds: number
  loggedBreakSeconds: number
  effectiveBreakSeconds: number
  autoBreakApplied: boolean
  spansDesignatedBreak: boolean
  netWorkedSeconds: number
  scheduledClose: Date
  isPastOfficeClose: boolean
  withinCloseGraceWindow: boolean
  rawPostCloseSeconds: number
  effectiveOvertimeStart: Date | null
  overtimeSeconds: number
}

export function calculateShiftMetrics(params: {
  checkIn: Date
  end: Date
  loggedBreakSeconds: number
  dutyMode: AttendanceDutyMode
  policy: SchedulePolicy
  manualOvertimeStart?: Date | null
  /**
   * When false, post-closing time is NOT counted as overtime (e.g., employee forgot to clock out on time
   * or did not actually perform overtime work). Defaults to true when past closing + grace period.
   */
  includeOvertime?: boolean
}): ShiftCalculationResult {
  const { checkIn, end, loggedBreakSeconds, dutyMode, policy, manualOvertimeStart = null, includeOvertime } = params
  const boundaries = getScheduleBoundaries(checkIn, policy)
  const grossSeconds = Math.max(0, Math.floor((end.getTime() - checkIn.getTime()) / 1000))
  const cleanLoggedBreak = Math.max(0, Math.floor(loggedBreakSeconds))

  // 1. Automatic 1-hour break subtraction when shift spans the designated break period without break toggled
  const spansDesignatedBreak =
    dutyMode !== "emergency_callout" && shiftSpansBreakPeriod(checkIn, end, policy)

  const autoBreakApplied = spansDesignatedBreak && cleanLoggedBreak < boundaries.designatedBreakSeconds
  const effectiveBreakSeconds = autoBreakApplied
    ? Math.min(grossSeconds, boundaries.designatedBreakSeconds)
    : cleanLoggedBreak

  // 2. Overtime starts immediately after official office closing time (e.g., 5:00 PM)
  const isPastOfficeClose = end.getTime() > boundaries.workEnd.getTime()
  const rawPostCloseSeconds = isPastOfficeClose
    ? Math.floor((end.getTime() - boundaries.workEnd.getTime()) / 1000)
    : 0
  const withinCloseGraceWindow = isPastOfficeClose && rawPostCloseSeconds <= boundaries.graceMinutes * 60

  let effectiveOvertimeStart: Date | null = null
  let overtimeSeconds = 0

  if (dutyMode === "emergency_callout") {
    if (manualOvertimeStart && end.getTime() > manualOvertimeStart.getTime()) {
      effectiveOvertimeStart = manualOvertimeStart
      overtimeSeconds = Math.floor((end.getTime() - manualOvertimeStart.getTime()) / 1000)
    }
  } else if (isPastOfficeClose) {
    // Only count overtime if user confirmed OT (or defaulted ON because they passed closing + grace / started OT)
    const shouldCountOt =
      includeOvertime !== undefined ? includeOvertime : Boolean(manualOvertimeStart) || !withinCloseGraceWindow

    if (shouldCountOt) {
      effectiveOvertimeStart = boundaries.workEnd
      overtimeSeconds = rawPostCloseSeconds
    }
  }

  const netWorkedSeconds = Math.max(0, grossSeconds - effectiveBreakSeconds)

  return {
    grossSeconds,
    loggedBreakSeconds: cleanLoggedBreak,
    effectiveBreakSeconds,
    autoBreakApplied,
    spansDesignatedBreak,
    netWorkedSeconds,
    scheduledClose: boundaries.workEnd,
    isPastOfficeClose,
    withinCloseGraceWindow,
    rawPostCloseSeconds,
    effectiveOvertimeStart,
    overtimeSeconds,
  }
}
