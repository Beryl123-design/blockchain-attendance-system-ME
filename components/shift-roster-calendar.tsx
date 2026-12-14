"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { toast } from "@/components/ui/use-toast"
import { useAuth } from "@/components/auth-provider"
import { cn } from "@/lib/utils"
import { departmentsMatch, normalizeDepartmentName } from "@/lib/departments"
import {
  createAuditLog,
  createShiftRoster,
  deleteShiftRoster,
  getLeaveApplications,
  getShiftRosters,
  getUsers,
  updateShiftRoster,
  type AppUser,
  type LeaveApplication,
  type ShiftRosterRecord,
  type ShiftRosterType,
} from "@/lib/api-client"
import {
  OVERLAY_CODE_CONFIG,
  SHIFT_TYPE_CONFIG,
  formatIsoDateUtc,
  getGhanaPublicHolidayName,
  getGhanaPublicHolidaysForYear,
  isFieldShiftDepartment,
  isWeekendIso,
  resolveUserDaySchedule,
} from "@/lib/shift-schedule"

export interface ShiftRosterCalendarProps {
  mode: "employee" | "supervisor" | "hr" | "admin"
  department?: string
  teamMembers?: AppUser[]
  onChanged?: () => void
}

const WEEKDAY_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]

type RotationPreset = "rotating_4_2" | "field_weekend_standby" | "mon_fri_office"

function getTodayIso(): string {
  const now = new Date()
  return formatIsoDateUtc(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

function getDaysInMonth(year: number, monthIndex0: number): string[] {
  const count = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate()
  const list: string[] = []
  for (let d = 1; d <= count; d++) {
    list.push(formatIsoDateUtc(year, monthIndex0 + 1, d))
  }
  return list
}

export function ShiftRosterCalendar({
  mode,
  department,
  teamMembers,
  onChanged,
}: ShiftRosterCalendarProps) {
  const { profile } = useAuth()
  const todayIso = useMemo(() => getTodayIso(), [])
  const nowRef = useMemo(() => new Date(), [])

  const [viewMode, setViewMode] = useState<"calendar" | "list">("calendar")
  const [selectedYear, setSelectedYear] = useState(nowRef.getFullYear())
  const [selectedMonth, setSelectedMonth] = useState(nowRef.getMonth()) // 0-indexed
  const [trackFilter, setTrackFilter] = useState<"all" | "field_shift" | "office_mon_fri">("all")
  const [deptFilter, setDeptFilter] = useState<string>("all")
  const [dateFilter, setDateFilter] = useState<"upcoming" | "all">("upcoming")
  const [searchQuery, setSearchQuery] = useState("")

  const [rosters, setRosters] = useState<ShiftRosterRecord[]>([])
  const [approvedLeaves, setApprovedLeaves] = useState<LeaveApplication[]>([])
  const [staffDirectory, setStaffDirectory] = useState<AppUser[]>(teamMembers || [])
  const [isLoading, setIsLoading] = useState(true)

  // Single-cell / single-day Assign or Edit Dialog
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [employeeId, setEmployeeId] = useState("")
  const [shiftDate, setShiftDate] = useState(todayIso)
  const [shiftType, setShiftType] = useState<ShiftRosterType>("field_duty")
  const [startTime, setStartTime] = useState("07:30")
  const [endTime, setEndTime] = useState("16:30")
  const [location, setLocation] = useState("ECG Accra West (Avenor)")
  const [notes, setNotes] = useState("")

  // Auto-Fill Rotation Generator Dialog
  const [rotationOpen, setRotationOpen] = useState(false)
  const [rotationEmployeeId, setRotationEmployeeId] = useState("")
  const [rotationPreset, setRotationPreset] = useState<RotationPreset>("rotating_4_2")
  const [rotationStartDate, setRotationStartDate] = useState(todayIso)
  const [rotationDays, setRotationDays] = useState("14")
  const [rotationLocation, setRotationLocation] = useState("ECG Accra West (Avenor) / Field Zone")
  const [isGenerating, setIsGenerating] = useState(false)

  const canPublish = mode === "supervisor" || mode === "hr" || mode === "admin"
  const deptScope = useMemo(
    () => (mode === "supervisor" ? normalizeDepartmentName(department || profile?.department) : ""),
    [mode, department, profile?.department],
  )

  useEffect(() => {
    if (teamMembers && teamMembers.length > 0) {
      setStaffDirectory(teamMembers)
    }
  }, [teamMembers])

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsLoading(true)
    try {
      const [rows, leaveRes, usersList] = await Promise.all([
        getShiftRosters({ allUsers: canPublish, employeeId: profile.uid }),
        getLeaveApplications({ allUsers: canPublish }).catch(() => ({ applications: [] as LeaveApplication[] })),
        canPublish && (!teamMembers || teamMembers.length === 0)
          ? getUsers(profile).catch(() => [] as AppUser[])
          : Promise.resolve(teamMembers || []),
      ])

      const scopedRosters = deptScope
        ? rows.filter((r) => departmentsMatch(r.department, deptScope) || r.employeeId === profile.uid)
        : rows

      setRosters(scopedRosters)
      setApprovedLeaves(leaveRes.applications.filter((l) => l.status === "approved"))

      if (canPublish) {
        const eligible = deptScope
          ? usersList.filter((u) => departmentsMatch(u.department, deptScope) && u.status === "Active")
          : usersList.filter((u) => u.status === "Active")
        setStaffDirectory(eligible)
      } else {
        setStaffDirectory([
          {
            id: profile.uid,
            uid: profile.uid,
            name: profile.name,
            email: profile.email,
            department: profile.department,
            role: profile.role,
            jobTitle: profile.jobTitle || "Staff",
            status: "Active",
            createdAt: "",
          },
        ])
      }
    } catch (error) {
      toast({
        title: "Failed to Load Shift Roster",
        description: error instanceof Error ? error.message : "Could not load scheduled shifts.",
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }, [profile, canPublish, deptScope, teamMembers])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const monthDays = useMemo(() => getDaysInMonth(selectedYear, selectedMonth), [selectedYear, selectedMonth])
  const monthPrefix = useMemo(
    () => `${String(selectedYear).padStart(4, "0")}-${String(selectedMonth + 1).padStart(2, "0")}`,
    [selectedYear, selectedMonth],
  )

  const monthHolidays = useMemo(() => {
    const yearMap = getGhanaPublicHolidaysForYear(selectedYear)
    const list: Array<{ date: string; name: string }> = []
    for (const [iso, name] of yearMap.entries()) {
      if (iso.startsWith(monthPrefix)) {
        list.push({ date: iso, name })
      }
    }
    return list.sort((a, b) => a.date.localeCompare(b.date))
  }, [selectedYear, monthPrefix])

  // Fast lookup maps for O(1) cell rendering
  const rosterByUserDate = useMemo(() => {
    const map = new Map<string, ShiftRosterRecord>()
    for (const r of rosters) {
      map.set(`${r.employeeId}__${r.shiftDate}`, r)
    }
    return map
  }, [rosters])

  const leaveByUserDate = useMemo(() => {
    const map = new Map<string, LeaveApplication>()
    for (const l of approvedLeaves) {
      for (const iso of monthDays) {
        if (l.startDate <= iso && l.endDate >= iso) {
          map.set(`${l.userId}__${iso}`, l)
        }
      }
    }
    return map
  }, [approvedLeaves, monthDays])

  const availableDepartments = useMemo(() => {
    const set = new Set<string>()
    for (const u of staffDirectory) {
      const norm = normalizeDepartmentName(u.department)
      if (norm) set.add(norm)
    }
    return Array.from(set).sort()
  }, [staffDirectory])

  const visibleStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return staffDirectory
      .filter((u) => {
        const isField = isFieldShiftDepartment(u.department)
        if (trackFilter === "field_shift" && !isField) return false
        if (trackFilter === "office_mon_fri" && isField) return false
        if (deptFilter !== "all" && !departmentsMatch(u.department, deptFilter)) return false
        if (!q) return true
        return (
          u.name.toLowerCase().includes(q) ||
          u.department.toLowerCase().includes(q) ||
          (u.jobTitle || "").toLowerCase().includes(q)
        )
      })
      .sort((a, b) => {
        // Group Field/Shift crews first so rotating schedules are front-and-center
        const aField = isFieldShiftDepartment(a.department) ? 0 : 1
        const bField = isFieldShiftDepartment(b.department) ? 0 : 1
        if (aField !== bField) return aField - bField
        return a.department.localeCompare(b.department) || a.name.localeCompare(b.name)
      })
  }, [staffDirectory, trackFilter, deptFilter, searchQuery])

  // KPI metrics for top strip
  const kpis = useMemo(() => {
    let expectedToday = 0
    for (const u of staffDirectory) {
      const uid = u.uid || u.id
      const rosterEntry = rosterByUserDate.get(`${uid}__${todayIso}`) || null
      const leaveEntry =
        approvedLeaves.find((l) => (l.userId === uid || l.userId === u.id) && l.startDate <= todayIso && l.endDate >= todayIso) ||
        null
      const resolved = resolveUserDaySchedule({ user: u, isoDate: todayIso, rosterEntry, leaveEntry })
      if (resolved.isExpectedOnDuty) expectedToday += 1
    }

    const monthPublished = rosters.filter((r) => r.shiftDate.startsWith(monthPrefix))
    const fieldOrRotatingMonth = monthPublished.filter(
      (r) =>
        r.shiftType === "field_duty" ||
        r.shiftType === "afternoon_shift" ||
        r.shiftType === "night_shift" ||
        r.shiftType === "standby_callout",
    ).length

    const holidayDutyMonth = monthPublished.filter((r) => {
      const meta = SHIFT_TYPE_CONFIG[r.shiftType]
      return meta?.isWorkingShift && Boolean(getGhanaPublicHolidayName(r.shiftDate))
    }).length

    return {
      expectedToday,
      fieldOrRotatingMonth,
      holidayDutyMonth,
      holidayCount: monthHolidays.length,
    }
  }, [staffDirectory, rosterByUserDate, approvedLeaves, todayIso, rosters, monthPrefix, monthHolidays.length])

  const filteredListEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return rosters.filter((r) => {
      if (dateFilter === "upcoming" && r.shiftDate < todayIso) return false
      if (deptFilter !== "all" && !departmentsMatch(r.department, deptFilter)) return false
      const isField = isFieldShiftDepartment(r.department)
      if (trackFilter === "field_shift" && !isField) return false
      if (trackFilter === "office_mon_fri" && isField) return false
      if (!q) return true
      return (
        r.employeeName.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.shiftDate.includes(q)
      )
    })
  }, [rosters, dateFilter, todayIso, deptFilter, trackFilter, searchQuery])

  const goPrevMonth = () => {
    if (selectedMonth === 0) {
      setSelectedMonth(11)
      setSelectedYear((y) => y - 1)
    } else {
      setSelectedMonth((m) => m - 1)
    }
  }

  const goNextMonth = () => {
    if (selectedMonth === 11) {
      setSelectedMonth(0)
      setSelectedYear((y) => y + 1)
    } else {
      setSelectedMonth((m) => m + 1)
    }
  }

  const goTodayMonth = () => {
    setSelectedYear(nowRef.getFullYear())
    setSelectedMonth(nowRef.getMonth())
  }

  const handleShiftTypeSelect = (nextType: ShiftRosterType) => {
    setShiftType(nextType)
    const cfg = SHIFT_TYPE_CONFIG[nextType]
    if (cfg) {
      setStartTime(cfg.defaultStart)
      setEndTime(cfg.defaultEnd)
    }
  }

  const openCellEditor = (user: AppUser, isoDate: string, existing: ShiftRosterRecord | null) => {
    if (!canPublish) return
    const uid = user.uid || user.id
    setEmployeeId(uid)
    setShiftDate(isoDate)
    if (existing) {
      setEditingEntryId(existing.id)
      setShiftType(existing.shiftType)
      setStartTime(existing.startTime)
      setEndTime(existing.endTime)
      setLocation(existing.location)
      setNotes(existing.notes || "")
    } else {
      setEditingEntryId(null)
      const defaultType: ShiftRosterType = isFieldShiftDepartment(user.department) ? "field_duty" : "day_office"
      const cfg = SHIFT_TYPE_CONFIG[defaultType]
      setShiftType(defaultType)
      setStartTime(cfg.defaultStart)
      setEndTime(cfg.defaultEnd)
      setLocation(
        isFieldShiftDepartment(user.department)
          ? "ECG Accra West — Field / Substation Zone"
          : "ECG Accra West (Avenor HQ)",
      )
      setNotes("")
    }
    setEditorOpen(true)
  }

  const handleSaveShiftCell = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile) return
    const targetUser = staffDirectory.find((u) => u.uid === employeeId || u.id === employeeId)
    if (!targetUser) {
      toast({
        title: "Select Staff Member",
        description: "Choose a staff member to schedule on the shift roster.",
        variant: "destructive",
      })
      return
    }

    setIsSaving(true)
    try {
      const uid = targetUser.uid || targetUser.id
      const existing = editingEntryId
        ? rosters.find((r) => r.id === editingEntryId) || null
        : rosterByUserDate.get(`${uid}__${shiftDate}`) || null

      if (existing) {
        await updateShiftRoster(existing.id, {
          shiftDate,
          shiftType,
          startTime,
          endTime,
          location: location.trim() || "ECG Accra West (Avenor)",
          notes: notes.trim() || null,
        })
      } else {
        await createShiftRoster({
          department: normalizeDepartmentName(targetUser.department) || deptScope || "General",
          employeeId: uid,
          employeeName: targetUser.name,
          employeeEmail: targetUser.email,
          shiftDate,
          shiftType,
          startTime,
          endTime,
          location: location.trim() || "ECG Accra West (Avenor)",
          notes: notes.trim() || null,
          publishedByName: profile.name,
        })
      }

      const holidayName = getGhanaPublicHolidayName(shiftDate)
      await createAuditLog({
        eventType: "Shift Roster Published",
        description: `${profile.name} set ${targetUser.name} to ${SHIFT_TYPE_CONFIG[shiftType].label} (${SHIFT_TYPE_CONFIG[shiftType].code}) on ${shiftDate}${holidayName ? ` [Ghana PH: ${holidayName}]` : ""}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: existing ? "Shift Updated" : "Shift Published",
        description: `${targetUser.name} scheduled as ${SHIFT_TYPE_CONFIG[shiftType].label} on ${shiftDate}.`,
      })
      setEditorOpen(false)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Save Failed",
        description: error instanceof Error ? error.message : "Could not save shift roster entry.",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
    }
  }

  const handleDeleteEntry = async (entry: ShiftRosterRecord) => {
    setDeletingId(entry.id)
    try {
      await deleteShiftRoster(entry.id)
      toast({
        title: "Shift Override Cleared",
        description: `Removed ${entry.employeeName}'s scheduled entry for ${entry.shiftDate}.`,
      })
      setEditorOpen(false)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Delete Failed",
        description: error instanceof Error ? error.message : "Could not remove shift entry.",
        variant: "destructive",
      })
    } finally {
      setDeletingId(null)
    }
  }

  const handleAutoFillRotation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile) return
    const targetUser = staffDirectory.find((u) => u.uid === rotationEmployeeId || u.id === rotationEmployeeId)
    if (!targetUser) {
      toast({
        title: "Choose Staff Member",
        description: "Select a staff member to generate a shift rotation for.",
        variant: "destructive",
      })
      return
    }

    const totalDays = Math.min(31, Math.max(1, Number(rotationDays) || 14))
    const [sy, sm, sd] = rotationStartDate.split("-").map(Number)
    const startUtc = new Date(Date.UTC(sy, (sm || 1) - 1, sd || 1))
    const uid = targetUser.uid || targetUser.id

    setIsGenerating(true)
    try {
      let publishedCount = 0
      const rotatingCycle: ShiftRosterType[] = [
        "day_office",
        "day_office",
        "afternoon_shift",
        "afternoon_shift",
        "night_shift",
        "night_shift",
        "off_duty",
        "off_duty",
      ]

      for (let i = 0; i < totalDays; i++) {
        const d = new Date(startUtc.getTime() + i * 86400000)
        const iso = formatIsoDateUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
        const weekend = isWeekendIso(iso)
        const holiday = getGhanaPublicHolidayName(iso)

        let chosenType: ShiftRosterType
        if (rotationPreset === "rotating_4_2") {
          // 24/7 continuous shift rotation — explicitly includes weekends & Ghana Public Holidays
          chosenType = rotatingCycle[i % rotatingCycle.length]
        } else if (rotationPreset === "field_weekend_standby") {
          if (weekend || holiday) {
            chosenType = i % 2 === 0 ? "standby_callout" : "off_duty"
          } else {
            chosenType = "field_duty"
          }
        } else {
          // Mon–Fri office schedule — skips weekends & Ghana PH by setting off_duty on weekends and skipping PH
          if (holiday) continue
          chosenType = weekend ? "off_duty" : "day_office"
        }

        const cfg = SHIFT_TYPE_CONFIG[chosenType]
        const existing = rosterByUserDate.get(`${uid}__${iso}`)
        const payloadLocation = rotationLocation.trim() || "ECG Accra West (Avenor)"

        if (existing) {
          await updateShiftRoster(existing.id, {
            shiftDate: iso,
            shiftType: chosenType,
            startTime: cfg.defaultStart,
            endTime: cfg.defaultEnd,
            location: payloadLocation,
            notes: holiday && cfg.isWorkingShift ? `Holiday Duty (${holiday})` : null,
          })
        } else {
          await createShiftRoster({
            department: normalizeDepartmentName(targetUser.department) || deptScope || "General",
            employeeId: uid,
            employeeName: targetUser.name,
            employeeEmail: targetUser.email,
            shiftDate: iso,
            shiftType: chosenType,
            startTime: cfg.defaultStart,
            endTime: cfg.defaultEnd,
            location: payloadLocation,
            notes: holiday && cfg.isWorkingShift ? `Holiday Duty (${holiday})` : null,
            publishedByName: profile.name,
          })
        }
        publishedCount += 1
      }

      await createAuditLog({
        eventType: "Shift Roster Batch Published",
        description: `${profile.name} generated ${publishedCount} shift days (${rotationPreset}) for ${targetUser.name} starting ${rotationStartDate}.`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: "Rotation Published",
        description: `Scheduled ${publishedCount} days for ${targetUser.name} starting ${rotationStartDate}.`,
      })
      setRotationOpen(false)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Rotation Failed",
        description: error instanceof Error ? error.message : "Could not generate shift rotation.",
        variant: "destructive",
      })
    } finally {
      setIsGenerating(false)
    }
  }

  // Build traditional Mon–Sun monthly calendar cells for Employee personal view
  const employeeCalendarGrid = useMemo(() => {
    const firstDt = new Date(Date.UTC(selectedYear, selectedMonth, 1))
    const mondayOffset = (firstDt.getUTCDay() + 6) % 7 // Mon=0 .. Sun=6
    const cells: Array<{ isoDate: string | null }> = []
    for (let i = 0; i < mondayOffset; i++) cells.push({ isoDate: null })
    for (const iso of monthDays) cells.push({ isoDate: iso })
    while (cells.length % 7 !== 0) cells.push({ isoDate: null })
    return cells
  }, [selectedYear, selectedMonth, monthDays])

  const selectedDateHoliday = getGhanaPublicHolidayName(shiftDate)
  const editingExistingEntry = editingEntryId ? rosters.find((r) => r.id === editingEntryId) || null : null

  return (
    <div className="space-y-5">
      {/* Top Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Expected On Duty Today</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-steel-blue">{kpis.expectedToday}</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {getGhanaPublicHolidayName(todayIso)
                ? `PH: ${getGhanaPublicHolidayName(todayIso)}`
                : isWeekendIso(todayIso)
                  ? "Weekend (rostered staff only)"
                  : todayIso}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Field &amp; Rotating Shifts</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-teal-700">{kpis.fieldOrRotatingMonth}</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Published in {MONTH_NAMES[selectedMonth]}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Public Holiday Duty</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-indigo-700">{kpis.holidayDutyMonth}</div>
            <p className="text-xs text-muted-foreground mt-0.5">Field / shift slots on PH</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Ghana Public Holidays</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-purple-700">{kpis.holidayCount}</div>
            <p className="text-xs text-muted-foreground mt-0.5 truncate" title={monthHolidays.map((h) => `${h.date.slice(8)} ${h.name}`).join(", ")}>
              {monthHolidays.length > 0
                ? monthHolidays.map((h) => `${Number(h.date.slice(8))} ${h.name.split(" ")[0]}`).join(" · ")
                : `None in ${MONTH_NAMES[selectedMonth]}`}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Roster Calendar Card */}
      <Card>
        <CardHeader className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4">
          <div>
            <CardTitle className="text-navy flex items-center gap-2">
              <CalendarRange className="h-5 w-5 text-steel-blue" />
              {mode === "employee"
                ? "My Monthly Shift Roster & Ghana Holidays"
                : deptScope
                  ? `${deptScope} Shift Roster Calendar`
                  : "ECG Monthly Shift Roster Calendar"}
            </CardTitle>
            <CardDescription>
              {canPublish
                ? "Click any calendar cell to assign or edit shifts. Mon–Fri office staff automatically observe weekends & Ghana Public Holidays (PH); field crews follow published shift coverage."
                : "Your color-coded monthly duty schedule, approved leave, weekend rest, and Ghana Public Holidays (PH)."}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border bg-slate-50 p-0.5">
              <Button
                type="button"
                size="sm"
                variant={viewMode === "calendar" ? "default" : "ghost"}
                className={cn("h-7 px-2.5 text-xs", viewMode === "calendar" && "bg-steel-blue text-white")}
                onClick={() => setViewMode("calendar")}
              >
                <CalendarDays className="h-3.5 w-3.5 mr-1.5" />
                Calendar
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewMode === "list" ? "default" : "ghost"}
                className={cn("h-7 px-2.5 text-xs", viewMode === "list" && "bg-steel-blue text-white")}
                onClick={() => setViewMode("list")}
              >
                <List className="h-3.5 w-3.5 mr-1.5" />
                List
              </Button>
            </div>
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={isLoading}>
              <RefreshCw className={cn("h-3.5 w-3.5 mr-1.5", isLoading && "animate-spin")} />
              Refresh
            </Button>
            {canPublish && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-steel-blue/40 text-navy hover:bg-blue-50"
                  onClick={() => {
                    if (!rotationEmployeeId && visibleStaff[0]) {
                      setRotationEmployeeId(visibleStaff[0].uid || visibleStaff[0].id)
                    }
                    setRotationOpen(true)
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5 mr-1.5 text-steel-blue" />
                  Auto-Fill Rotation
                </Button>
                <Button
                  size="sm"
                  className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                  onClick={() => {
                    const target = visibleStaff[0] || staffDirectory[0]
                    if (target) {
                      openCellEditor(target, todayIso, rosterByUserDate.get(`${target.uid || target.id}__${todayIso}`) || null)
                    } else {
                      setEditorOpen(true)
                    }
                  }}
                >
                  <Plus className="h-3.5 w-3.5 mr-1.5" />
                  Assign Shift
                </Button>
              </>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Month Navigation + Filters */}
          <div className="flex flex-col xl:flex-row gap-3 xl:items-center justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {viewMode === "calendar" ? (
                <div className="inline-flex items-center gap-1 rounded-md border bg-white px-1 py-0.5">
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={goPrevMonth}>
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="min-w-[135px] text-center text-sm font-semibold text-navy">
                    {MONTH_NAMES[selectedMonth]} {selectedYear}
                  </span>
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={goNextMonth}>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs ml-1" onClick={goTodayMonth}>
                    Today
                  </Button>
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant={dateFilter === "upcoming" ? "default" : "outline"}
                    className={dateFilter === "upcoming" ? "bg-steel-blue text-white" : ""}
                    onClick={() => setDateFilter("upcoming")}
                  >
                    Today &amp; Upcoming
                  </Button>
                  <Button
                    size="sm"
                    variant={dateFilter === "all" ? "default" : "outline"}
                    className={dateFilter === "all" ? "bg-steel-blue text-white" : ""}
                    onClick={() => setDateFilter("all")}
                  >
                    All History
                  </Button>
                </div>
              )}

              {canPublish && (
                <div className="inline-flex rounded-md border bg-slate-50 p-0.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={trackFilter === "all" ? "default" : "ghost"}
                    className={cn("h-7 px-2.5 text-xs", trackFilter === "all" && "bg-navy text-white")}
                    onClick={() => setTrackFilter("all")}
                  >
                    All Staff
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={trackFilter === "field_shift" ? "default" : "ghost"}
                    className={cn("h-7 px-2.5 text-xs", trackFilter === "field_shift" && "bg-teal-700 text-white")}
                    onClick={() => setTrackFilter("field_shift")}
                  >
                    Field / 24-7 Shift
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={trackFilter === "office_mon_fri" ? "default" : "ghost"}
                    className={cn("h-7 px-2.5 text-xs", trackFilter === "office_mon_fri" && "bg-steel-blue text-white")}
                    onClick={() => setTrackFilter("office_mon_fri")}
                  >
                    Mon–Fri Office
                  </Button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canPublish && !deptScope && availableDepartments.length > 1 && (
                <Select value={deptFilter} onValueChange={setDeptFilter}>
                  <SelectTrigger className="h-9 w-[190px] text-xs">
                    <SelectValue placeholder="All Departments" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Departments</SelectItem>
                    {availableDepartments.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {canPublish && (
                <div className="relative w-full sm:w-56">
                  <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search staff or dept..."
                    className="pl-8 h-9 text-xs"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Color-Coded Shift Legend */}
          <div className="rounded-lg border bg-slate-50/70 px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
            <span className="font-semibold text-navy mr-1">Shift Key:</span>
            {(Object.keys(SHIFT_TYPE_CONFIG) as ShiftRosterType[]).map((key) => {
              const cfg = SHIFT_TYPE_CONFIG[key]
              return (
                <span key={key} className="inline-flex items-center gap-1.5 text-slate-700">
                  <span
                    className={cn(
                      "inline-flex items-center justify-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none",
                      cfg.cellClass,
                    )}
                  >
                    {cfg.code}
                  </span>
                  <span>{cfg.shortLabel}</span>
                </span>
              )
            })}
            {(["L", "PH"] as const).map((key) => {
              const cfg = OVERLAY_CODE_CONFIG[key]
              return (
                <span key={key} className="inline-flex items-center gap-1.5 text-slate-700">
                  <span
                    className={cn(
                      "inline-flex items-center justify-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none",
                      cfg.cellClass,
                    )}
                  >
                    {cfg.code}
                  </span>
                  <span>{cfg.shortLabel}</span>
                </span>
              )
            })}
            <span className="inline-flex items-center gap-1 text-purple-800 ml-auto">
              <span className="inline-block h-2 w-2 rounded-full bg-purple-600" />
              <span>Purple dot = Field shift falling on a Ghana Public Holiday</span>
            </span>
          </div>

          {/* Month Holidays Banner if any Ghana PH exist in this month */}
          {viewMode === "calendar" && monthHolidays.length > 0 && (
            <div className="rounded-md border border-purple-200 bg-purple-50/60 px-3 py-2 flex flex-wrap items-center gap-2 text-xs text-purple-900">
              <span className="font-semibold">Ghana Public Holidays ({MONTH_NAMES[selectedMonth]}):</span>
              {monthHolidays.map((h) => (
                <Badge key={h.date} variant="outline" className="bg-white border-purple-300 text-purple-900 text-[11px]">
                  {h.date.slice(5)} · {h.name}
                </Badge>
              ))}
            </div>
          )}

          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Loading monthly shift roster...
            </div>
          ) : viewMode === "calendar" && mode === "employee" && staffDirectory[0] ? (
            /* Employee Personal 7-Column Monthly Calendar */
            <div className="rounded-lg border overflow-hidden">
              <div className="grid grid-cols-7 bg-slate-100 border-b text-center text-xs font-semibold text-navy">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((dayName, idx) => (
                  <div key={dayName} className={cn("py-2", idx >= 5 && "bg-slate-200/70 text-slate-700")}>
                    {dayName}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y bg-white">
                {employeeCalendarGrid.map((slot, idx) => {
                  if (!slot.isoDate) {
                    return <div key={`empty-${idx}`} className="min-h-[84px] bg-slate-50/50" />
                  }
                  const me = staffDirectory[0]
                  const uid = me.uid || me.id
                  const rosterEntry = rosterByUserDate.get(`${uid}__${slot.isoDate}`) || null
                  const leaveEntry = leaveByUserDate.get(`${uid}__${slot.isoDate}`) || null
                  const resolved = resolveUserDaySchedule({
                    user: me,
                    isoDate: slot.isoDate,
                    rosterEntry,
                    leaveEntry,
                  })
                  const isToday = slot.isoDate === todayIso
                  return (
                    <div
                      key={slot.isoDate}
                      className={cn(
                        "min-h-[88px] p-2 flex flex-col justify-between transition-colors",
                        resolved.isWeekend && "bg-slate-50/80",
                        resolved.holidayName && "bg-purple-50/40",
                        isToday && "ring-2 ring-inset ring-steel-blue bg-blue-50/30",
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className={cn("text-xs font-semibold", isToday ? "text-steel-blue" : "text-slate-700")}>
                          {Number(slot.isoDate.slice(8))}
                        </span>
                        {resolved.holidayName && (
                          <span
                            className="rounded bg-purple-100 text-purple-900 border border-purple-300 px-1 text-[9px] font-bold"
                            title={resolved.holidayName}
                          >
                            PH
                          </span>
                        )}
                      </div>
                      <div className="space-y-1 mt-1">
                        <div
                          className={cn(
                            "rounded border px-1.5 py-0.5 text-[11px] font-semibold flex items-center justify-between gap-1",
                            resolved.meta.cellClass,
                            resolved.source === "default_office" && "border-dashed opacity-85",
                          )}
                        >
                          <span>{resolved.code}</span>
                          <span className="truncate font-normal text-[10px]">{resolved.meta.shortLabel}</span>
                        </div>
                        {resolved.rosterEntry && resolved.meta.isWorkingShift && (
                          <p className="text-[10px] text-slate-600 truncate">
                            {resolved.rosterEntry.startTime}–{resolved.rosterEntry.endTime}
                          </p>
                        )}
                        {resolved.holidayName && (
                          <p className="text-[9px] text-purple-800 truncate" title={resolved.holidayName}>
                            {resolved.holidayName}
                          </p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : viewMode === "calendar" ? (
            /* Supervisor / HR / Admin Color-Coded Monthly Matrix (Staff x Days) */
            visibleStaff.length === 0 ? (
              <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
                No staff match your current department or schedule track filter.
              </div>
            ) : (
              <div className="rounded-lg border overflow-x-auto bg-white">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b">
                      <th className="sticky left-0 z-20 bg-slate-100 border-r px-3 py-2 text-left font-semibold text-navy min-w-[205px]">
                        Staff Member &amp; Track
                      </th>
                      {monthDays.map((iso) => {
                        const dt = new Date(`${iso}T00:00:00Z`)
                        const dow = dt.getUTCDay()
                        const weekend = dow === 0 || dow === 6
                        const holidayName = getGhanaPublicHolidayName(iso)
                        const isToday = iso === todayIso
                        return (
                          <th
                            key={iso}
                            title={holidayName ? `${iso} — Ghana Public Holiday: ${holidayName}` : iso}
                            className={cn(
                              "px-1 py-1.5 text-center border-r last:border-r-0 min-w-[38px] font-medium",
                              weekend && "bg-slate-200/75 text-slate-700",
                              holidayName && "bg-purple-100/80 text-purple-900",
                              isToday && "bg-steel-blue text-white",
                            )}
                          >
                            <div className="text-[10px] leading-tight opacity-80">{WEEKDAY_SHORT[dow]}</div>
                            <div className="font-bold leading-tight">{Number(iso.slice(8))}</div>
                            {holidayName && (
                              <div
                                className={cn(
                                  "text-[8px] font-extrabold tracking-tight leading-none mt-0.5",
                                  isToday ? "text-yellow-200" : "text-purple-800",
                                )}
                              >
                                PH
                              </div>
                            )}
                          </th>
                        )
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visibleStaff.map((staff) => {
                      const uid = staff.uid || staff.id
                      const isField = isFieldShiftDepartment(staff.department)
                      return (
                        <tr key={uid} className="hover:bg-slate-50/60">
                          <td className="sticky left-0 z-10 bg-white border-r px-3 py-2 align-middle">
                            <div className="font-semibold text-navy truncate max-w-[190px]" title={staff.name}>
                              {staff.name}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-[10px] text-muted-foreground truncate max-w-[115px]" title={staff.department}>
                                {staff.department}
                              </span>
                              <span
                                className={cn(
                                  "rounded px-1 py-0.2 text-[9px] font-semibold border shrink-0",
                                  isField
                                    ? "bg-teal-50 text-teal-800 border-teal-200"
                                    : "bg-slate-100 text-slate-600 border-slate-200",
                                )}
                              >
                                {isField ? "24/7 Field" : "Mon–Fri"}
                              </span>
                            </div>
                          </td>
                          {monthDays.map((iso) => {
                            const rosterEntry = rosterByUserDate.get(`${uid}__${iso}`) || null
                            const leaveEntry = leaveByUserDate.get(`${uid}__${iso}`) || null
                            const resolved = resolveUserDaySchedule({
                              user: staff,
                              isoDate: iso,
                              rosterEntry,
                              leaveEntry,
                            })
                            const isToday = iso === todayIso
                            const tooltipParts = [
                              `${staff.name} (${iso})`,
                              `${resolved.meta.label} [${resolved.code}]`,
                              resolved.rosterEntry
                                ? `Published: ${resolved.rosterEntry.startTime}–${resolved.rosterEntry.endTime} @ ${resolved.rosterEntry.location}`
                                : resolved.source === "default_office"
                                  ? "Default Mon–Fri Office Schedule"
                                  : resolved.source === "unscheduled_field"
                                    ? "Regular Weekday Field Duty (click to assign specific shift)"
                                    : resolved.source === "weekend_off"
                                      ? "Weekend Rest (Off-Duty)"
                                      : "",
                              resolved.holidayName
                                ? resolved.isPublicHolidayDuty
                                  ? `Ghana Public Holiday (${resolved.holidayName}) — Holiday Duty Scheduled`
                                  : `Ghana Public Holiday: ${resolved.holidayName}`
                                : "",
                            ].filter(Boolean)

                            return (
                              <td
                                key={iso}
                                className={cn(
                                  "p-0.5 text-center border-r last:border-r-0 align-middle",
                                  resolved.isWeekend && "bg-slate-100/70",
                                  resolved.holidayName && "bg-purple-50/50",
                                  isToday && "bg-blue-50/70",
                                )}
                              >
                                <button
                                  type="button"
                                  disabled={!canPublish}
                                  title={tooltipParts.join("\n")}
                                  onClick={() => openCellEditor(staff, iso, rosterEntry)}
                                  className={cn(
                                    "relative w-full h-8 rounded border font-mono text-[10px] font-bold transition-all flex items-center justify-center",
                                    resolved.meta.cellClass,
                                    resolved.source !== "roster" &&
                                      resolved.source !== "leave" &&
                                      resolved.source !== "public_holiday" &&
                                      "border-dashed opacity-75",
                                    canPublish && "cursor-pointer",
                                  )}
                                >
                                  <span>{resolved.code}</span>
                                  {resolved.isPublicHolidayDuty && (
                                    <span
                                      className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-purple-600 ring-1 ring-white"
                                      aria-label="Ghana Public Holiday Duty"
                                    />
                                  )}
                                </button>
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : /* Classic List View */
          filteredListEntries.length === 0 ? (
            <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
              {canPublish
                ? "No published shift overrides for this filter. Switch to Calendar view or click Assign Shift."
                : "No upcoming shifts have been published to your roster yet."}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredListEntries.map((entry) => {
                const typeInfo = SHIFT_TYPE_CONFIG[entry.shiftType] || SHIFT_TYPE_CONFIG.day_office
                const isToday = entry.shiftDate === todayIso
                const holidayName = getGhanaPublicHolidayName(entry.shiftDate)
                return (
                  <div
                    key={entry.id}
                    className={cn(
                      "rounded-lg border bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                      isToday && "border-steel-blue/50 bg-blue-50/20",
                    )}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-navy">{entry.shiftDate}</span>
                        {isToday && (
                          <Badge className="bg-steel-blue text-white hover:bg-steel-blue text-[10px]">Today</Badge>
                        )}
                        <Badge variant="outline" className={typeInfo.badgeClass}>
                          {typeInfo.code} · {typeInfo.label}
                        </Badge>
                        {holidayName && (
                          <Badge variant="outline" className="bg-purple-50 text-purple-900 border-purple-300 text-[10px]">
                            PH · {holidayName}
                          </Badge>
                        )}
                        <Badge variant="outline" className="text-[11px]">
                          {entry.department}
                        </Badge>
                      </div>
                      <p className="font-semibold text-sm text-navy">{entry.employeeName}</p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-steel-blue" />
                          {entry.startTime} – {entry.endTime}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-steel-blue" />
                          {entry.location}
                        </span>
                        <span>Published by {entry.publishedByName}</span>
                      </div>
                      {entry.notes && <p className="text-xs text-slate-600">{entry.notes}</p>}
                    </div>

                    {canPublish && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-600 border-red-200 hover:bg-red-50 shrink-0"
                        disabled={deletingId === entry.id}
                        onClick={() => void handleDeleteEntry(entry)}
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" />
                        Remove
                      </Button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Single Shift Cell Assign / Edit Dialog */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-navy">
              {editingExistingEntry ? "Update Scheduled Shift" : "Assign Shift on Roster"}
            </DialogTitle>
            <DialogDescription>
              Assign morning, afternoon, night, field duty, standby call-out, or a scheduled rest day.
            </DialogDescription>
          </DialogHeader>

          {selectedDateHoliday && (
            <div className="rounded-md border border-purple-200 bg-purple-50 px-3 py-2 text-xs text-purple-900">
              <strong>Ghana Public Holiday ({selectedDateHoliday}):</strong> Office workers automatically have this day off (PH). Publishing a working shift here schedules holiday duty for field/essential coverage.
            </div>
          )}

          <form onSubmit={(e) => void handleSaveShiftCell(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Staff Member</Label>
              <Select value={employeeId} onValueChange={setEmployeeId} disabled={Boolean(editingExistingEntry)}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose employee" />
                </SelectTrigger>
                <SelectContent>
                  {staffDirectory.map((u) => (
                    <SelectItem key={u.uid || u.id} value={u.uid || u.id}>
                      {u.name} · {u.department}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="rstDate">Shift Date</Label>
                <Input
                  id="rstDate"
                  type="date"
                  value={shiftDate}
                  onChange={(e) => setShiftDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Shift Type</Label>
                <Select value={shiftType} onValueChange={(v) => handleShiftTypeSelect(v as ShiftRosterType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="day_office">M · Morning / Day Office (08:00–17:00)</SelectItem>
                    <SelectItem value="afternoon_shift">A · Afternoon Shift (14:00–22:00)</SelectItem>
                    <SelectItem value="night_shift">N · Night Shift (22:00–06:00)</SelectItem>
                    <SelectItem value="field_duty">F · Field / Substation Duty (07:30–16:30)</SelectItem>
                    <SelectItem value="standby_callout">S · Standby / Call-Out (17:00–08:00)</SelectItem>
                    <SelectItem value="off_duty">OFF · Scheduled Rest / Off Day</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="rstStart">Start Time</Label>
                <Input
                  id="rstStart"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rstEnd">End Time</Label>
                <Input
                  id="rstEnd"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rstLoc">Assigned Duty Station / Site</Label>
              <Input
                id="rstLoc"
                placeholder="e.g., ECG Accra West (Avenor) / Achimota BSP Substation"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rstNotes">Shift Instructions (Optional)</Label>
              <Textarea
                id="rstNotes"
                rows={2}
                placeholder="Handover notes, holiday duty allowance note, or substation assignment..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2">
              {editingExistingEntry ? (
                <Button
                  type="button"
                  variant="outline"
                  className="text-red-600 border-red-200 hover:bg-red-50"
                  disabled={deletingId === editingExistingEntry.id || isSaving}
                  onClick={() => void handleDeleteEntry(editingExistingEntry)}
                >
                  <Trash2 className="h-4 w-4 mr-1.5" />
                  Clear Override
                </Button>
              ) : (
                <div />
              )}
              <div className="flex gap-2 justify-end">
                <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isSaving} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                  {isSaving ? "Saving..." : editingExistingEntry ? "Save Changes" : "Publish Shift"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Auto-Fill Shift Rotation Dialog */}
      <Dialog open={rotationOpen} onOpenChange={setRotationOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-navy flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-steel-blue" />
              Auto-Fill Shift Rotation Pattern
            </DialogTitle>
            <DialogDescription>
              Quickly populate multi-day shift cycles for field crews or office staff. Field rotations automatically carry through weekends and Ghana Public Holidays.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleAutoFillRotation(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Staff Member</Label>
              <Select value={rotationEmployeeId} onValueChange={setRotationEmployeeId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose staff member" />
                </SelectTrigger>
                <SelectContent>
                  {staffDirectory.map((u) => (
                    <SelectItem key={u.uid || u.id} value={u.uid || u.id}>
                      {u.name} · {u.department}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Rotation Pattern</Label>
              <Select value={rotationPreset} onValueChange={(v) => setRotationPreset(v as RotationPreset)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="rotating_4_2">
                    24/7 Rotating Shift (2M → 2A → 2N → 2 OFF · Includes Weekends &amp; PH)
                  </SelectItem>
                  <SelectItem value="field_weekend_standby">
                    Field Duty (Mon–Fri) + Weekend/PH Standby Call-Out
                  </SelectItem>
                  <SelectItem value="mon_fri_office">
                    Mon–Fri Standard Office (Weekends OFF, Observes Ghana PH)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="rotStart">Start Date</Label>
                <Input
                  id="rotStart"
                  type="date"
                  value={rotationStartDate}
                  onChange={(e) => setRotationStartDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rotDays">Number of Days</Label>
                <Select value={rotationDays} onValueChange={setRotationDays}>
                  <SelectTrigger id="rotDays">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="7">7 Days (1 Week)</SelectItem>
                    <SelectItem value="14">14 Days (2 Weeks)</SelectItem>
                    <SelectItem value="30">30 Days (Full Month)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rotLoc">Primary Duty Station</Label>
              <Input
                id="rotLoc"
                value={rotationLocation}
                onChange={(e) => setRotationLocation(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRotationOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isGenerating} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                {isGenerating ? "Publishing Rotation..." : "Generate & Publish"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
