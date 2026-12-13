"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import {
  Briefcase,
  Zap,
  MapPin,
  Clock,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  Search,
  AlertTriangle,
  Navigation,
  Radio,
  Compass,
  FileCheck2,
  Loader2,
  Building2,
  ArrowRightLeft,
  Map as MapIcon,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"
import { toast } from "@/components/ui/use-toast"
import {
  getUsers,
  getAttendanceRecords,
  reviewAttendanceApproval,
  verifyAttendanceRecord,
  createAuditLog,
  getSchedulePolicy,
  DEFAULT_SCHEDULE_POLICY,
  hasFieldDutySegment,
  type AppUser,
  type AttendanceRecord,
  type SchedulePolicy,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { departmentsMatch, isUnassignedDepartment, normalizeDepartmentName } from "@/lib/departments"
import { OsmMapView, type OsmMapPin } from "@/components/osm-map-view"
import { getOsmExternalUrl, useReverseGeocode } from "@/lib/osm-geocoder"

// ECG Accra West Regional Office (Avenor HQ) reference coordinates
const AVENOR_HQ_LAT = 5.5718
const AVENOR_HQ_LNG = -0.2179

interface SupervisorFieldInspectorProps {
  departmentFilter?: string
  readOnly?: boolean
  initialSelectedId?: string | null
  onReviewed?: () => void
}

type QueueView = "pending" | "flagged" | "active" | "approved" | "rejected" | "all"
type DutyFilter = "all" | "field_work" | "emergency_callout"
type DateFilter = "all" | "today" | "week"

interface InspectionAnalysis {
  completed: boolean
  grossSeconds: number
  breakSeconds: number
  netSeconds: number
  overtimeSeconds: number
  hasStartGps: boolean
  hasEndGps: boolean
  distanceFromStartKm: number | null
  distanceFromHqKm: number | null
  flags: { code: string; label: string; severity: "warning" | "info" }[]
  timeframeStatus: { label: string; tone: "emerald" | "amber" | "neutral" }
}

function isFieldRecord(record: AttendanceRecord): boolean {
  return (
    hasFieldDutySegment(record) ||
    record.approvalStatus === "pending" ||
    record.approvalStatus === "approved" ||
    record.approvalStatus === "rejected"
  )
}

function getRecordCategory(record: AttendanceRecord): "field_work" | "emergency_callout" {
  if (
    record.dutyMode === "emergency_callout" ||
    record.status === "emergency" ||
    record.dutyTimeline?.some((evt) => evt.mode === "emergency_callout")
  ) {
    return "emergency_callout"
  }
  return "field_work"
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const R = 6371
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function formatExactTime(iso: string | null | undefined): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}

function formatDurationHm(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h === 0) return `${m}m`
  return `${h}h ${m.toString().padStart(2, "0")}m`
}

function formatScheduleLabel(time24: string): string {
  const [hStr, mStr] = time24.split(":")
  const h = Number(hStr)
  if (Number.isNaN(h)) return time24
  const suffix = h >= 12 ? "PM" : "AM"
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${mStr || "00"} ${suffix}`
}

function analyzeFieldShift(record: AttendanceRecord, policy: SchedulePolicy): InspectionAnalysis {
  const completed = Boolean(record.checkOut) || record.status === "out"
  const startMs = new Date(record.checkIn).getTime()
  const endMs = record.checkOut ? new Date(record.checkOut).getTime() : Date.now()
  const grossSeconds = Number.isNaN(startMs) || Number.isNaN(endMs) ? 0 : Math.max(0, Math.floor((endMs - startMs) / 1000))
  const breakSeconds = Math.max(0, record.totalBreakTime || 0)
  const netSeconds = Math.max(0, grossSeconds - breakSeconds)
  const overtimeSeconds = Math.max(0, record.overtime || 0)

  const hasStartGps = typeof record.latitude === "number" && typeof record.longitude === "number"
  const hasEndGps = typeof record.checkOutLatitude === "number" && typeof record.checkOutLongitude === "number"

  const distanceFromStartKm =
    hasStartGps && hasEndGps
      ? haversineKm(
          record.latitude as number,
          record.longitude as number,
          record.checkOutLatitude as number,
          record.checkOutLongitude as number,
        )
      : null

  const distanceFromHqKm = hasEndGps
    ? haversineKm(AVENOR_HQ_LAT, AVENOR_HQ_LNG, record.checkOutLatitude as number, record.checkOutLongitude as number)
    : null

  const flags: { code: string; label: string; severity: "warning" | "info" }[] = []

  if (completed && !hasEndGps) {
    flags.push({ code: "missing_end_gps", label: "Missing end-of-day GPS pin", severity: "warning" })
  }
  if (completed && record.clockOutMethod === "field" && distanceFromHqKm !== null && distanceFromHqKm < 0.25) {
    flags.push({
      code: "hq_proximity",
      label: `Clocked out ${Math.round(distanceFromHqKm * 1000)}m from Avenor HQ`,
      severity: "warning",
    })
  }
  if (completed && netSeconds < 1800) {
    flags.push({ code: "short_shift", label: "Very short shift (< 30 min)", severity: "warning" })
  }
  if (completed && grossSeconds > 12 * 3600) {
    flags.push({ code: "long_shift", label: "Extended shift (> 12 hours)", severity: "warning" })
  }
  if (completed && grossSeconds >= 5 * 3600 && breakSeconds === 0 && getRecordCategory(record) !== "emergency_callout") {
    flags.push({ code: "no_break_deducted", label: "No break deducted on 5h+ shift", severity: "warning" })
  }
  if (overtimeSeconds > 0) {
    flags.push({
      code: "has_overtime",
      label: `Overtime logged (+${formatDurationHm(overtimeSeconds)} after ${formatScheduleLabel(policy.workEndTime)})`,
      severity: "info",
    })
  }

  let timeframeStatus: InspectionAnalysis["timeframeStatus"] = {
    label: "Shift currently active in field",
    tone: "neutral",
  }

  if (completed) {
    const warningCount = flags.filter((f) => f.severity === "warning").length
    if (warningCount > 0) {
      timeframeStatus = {
        label: `${warningCount} verification flag${warningCount === 1 ? "" : "s"} — inspect before approval`,
        tone: "amber",
      }
    } else if (overtimeSeconds > 0) {
      timeframeStatus = {
        label: "GPS & timeframe verified (includes after-hours OT)",
        tone: "emerald",
      }
    } else {
      timeframeStatus = {
        label: "GPS coordinates & claimed timeframe align",
        tone: "emerald",
      }
    }
  }

  return {
    completed,
    grossSeconds,
    breakSeconds,
    netSeconds,
    overtimeSeconds,
    hasStartGps,
    hasEndGps,
    distanceFromStartKm,
    distanceFromHqKm,
    flags,
    timeframeStatus,
  }
}

export function SupervisorFieldInspector({
  departmentFilter,
  readOnly = false,
  initialSelectedId = null,
  onReviewed,
}: SupervisorFieldInspectorProps) {
  const { profile } = useAuth()
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [schedulePolicy, setSchedulePolicy] = useState<SchedulePolicy>(DEFAULT_SCHEDULE_POLICY)
  const [queueView, setQueueView] = useState<QueueView>("pending")
  const [dutyFilter, setDutyFilter] = useState<DutyFilter>("all")
  const [dateFilter, setDateFilter] = useState<DateFilter>("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId)
  const [reviewComment, setReviewComment] = useState("")
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [verifyingId, setVerifyingId] = useState<string | null>(null)
  const [verifiedResults, setVerifiedResults] = useState<
    Record<string, { verified: boolean; anchoredOnChain: boolean; checkedAt: string }>
  >({})
  const [showTeamMap, setShowTeamMap] = useState(true)

  useEffect(() => {
    if (initialSelectedId) {
      setSelectedId(initialSelectedId)
    }
  }, [initialSelectedId])

  const loadData = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const [attRes, policy, usersList] = await Promise.all([
        getAttendanceRecords({ allUsers: true }),
        getSchedulePolicy().catch(() => DEFAULT_SCHEDULE_POLICY),
        profile.role === "supervisor" ? getUsers(profile).catch(() => [] as AppUser[]) : Promise.resolve([] as AppUser[]),
      ])
      setSchedulePolicy(policy)

      const userById = new Map<string, AppUser>()
      for (const u of usersList) {
        userById.set(u.uid, u)
        userById.set(u.id, u)
      }

      const targetDept = normalizeDepartmentName(departmentFilter)
      const filtered = attRes.records
        .filter((r) => {
          if (!isFieldRecord(r)) return false
          if (profile.role === "supervisor") {
            // Supervisors cannot inspect or approve their own shifts or Admin/HR shifts
            if (r.userId === profile.uid || r.userId === profile.id) return false
            const member = userById.get(r.userId)
            if (member && (member.role === "admin" || member.role === "hr")) return false

            const effectiveDept = normalizeDepartmentName(member?.department || r.department)
            const isSameDept = departmentsMatch(effectiveDept, targetDept)
            const isUnassignedGeneral = isUnassignedDepartment(effectiveDept)
            if (!isSameDept && !isUnassignedGeneral) {
              return false
            }
          }
          return true
        })
        .map((r) => {
          const member = userById.get(r.userId)
          const liveDept = normalizeDepartmentName(member?.department || r.department) || r.department
          if (liveDept !== r.department) {
            return { ...r, department: liveDept }
          }
          return r
        })
      setRecords(filtered)
    } catch (error) {
      console.error("Failed to load field shift inspector records:", error)
      toast({
        title: "Sync Error",
        description: "Unable to load end-of-day field shifts.",
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }, [profile, departmentFilter])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const analyzedRecords = useMemo(
    () =>
      records.map((record) => ({
        record,
        analysis: analyzeFieldShift(record, schedulePolicy),
      })),
    [records, schedulePolicy],
  )

  const counts = useMemo(() => {
    let pending = 0
    let flagged = 0
    let active = 0
    let approved = 0
    let rejected = 0

    for (const { record, analysis } of analyzedRecords) {
      if (!analysis.completed) {
        active++
      } else {
        if (record.approvalStatus === "pending") pending++
        if (record.approvalStatus === "approved") approved++
        if (record.approvalStatus === "rejected") rejected++
        if (analysis.flags.some((f) => f.severity === "warning")) flagged++
      }
    }
    return { pending, flagged, active, approved, rejected }
  }, [analyzedRecords])

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const todayStr = new Date().toISOString().split("T")[0]
    const sevenDaysAgo = new Date()
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)

    return analyzedRecords.filter(({ record, analysis }) => {
      if (queueView === "pending" && !(analysis.completed && record.approvalStatus === "pending")) return false
      if (queueView === "flagged" && !(analysis.completed && analysis.flags.some((f) => f.severity === "warning")))
        return false
      if (queueView === "active" && analysis.completed) return false
      if (queueView === "approved" && record.approvalStatus !== "approved") return false
      if (queueView === "rejected" && record.approvalStatus !== "rejected") return false

      if (dutyFilter !== "all" && getRecordCategory(record) !== dutyFilter) return false
      if (dateFilter === "today" && record.date !== todayStr) return false
      if (dateFilter === "week" && new Date(record.date) < sevenDaysAgo) return false

      if (q) {
        const hay = [
          record.userName,
          record.userEmail,
          record.department,
          record.location || "",
          record.checkOutLocation || "",
          record.faultNote || "",
          record.date,
        ]
          .join(" ")
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [analyzedRecords, queueView, dutyFilter, dateFilter, searchQuery])

  // Keep a valid selected shift in the inspection workbench
  useEffect(() => {
    if (filteredItems.length === 0) {
      setSelectedId(null)
      return
    }
    if (!selectedId || !filteredItems.some((item) => item.record.id === selectedId)) {
      setSelectedId(filteredItems[0].record.id)
      setReviewComment("")
    }
  }, [filteredItems, selectedId])

  const activeItem = filteredItems.find((item) => item.record.id === selectedId) || null

  const { place: activeStartPlace } = useReverseGeocode(
    activeItem?.record.latitude,
    activeItem?.record.longitude,
    Boolean(activeItem?.analysis.hasStartGps),
  )
  const { place: activeEndPlace } = useReverseGeocode(
    activeItem?.record.checkOutLatitude,
    activeItem?.record.checkOutLongitude,
    Boolean(activeItem?.analysis.hasEndGps),
  )

  const teamMapPins = useMemo<OsmMapPin[]>(() => {
    const pins: OsmMapPin[] = []
    for (const { record, analysis } of filteredItems) {
      const lat = analysis.hasEndGps
        ? (record.checkOutLatitude as number)
        : analysis.hasStartGps
          ? (record.latitude as number)
          : null
      const lng = analysis.hasEndGps
        ? (record.checkOutLongitude as number)
        : analysis.hasStartGps
          ? (record.longitude as number)
          : null
      if (lat === null || lng === null) continue

      const isEmergency = getRecordCategory(record) === "emergency_callout"
      const hasWarning = analysis.flags.some((f) => f.severity === "warning")
      const variant = !analysis.completed
        ? "active"
        : hasWarning || isEmergency
          ? "emergency"
          : record.approvalStatus === "approved"
            ? "start"
            : "end"

      pins.push({
        id: `team-${record.id}`,
        lat,
        lng,
        title: record.userName,
        subtitle: `${record.department} · ${analysis.hasEndGps ? record.checkOutLocation || record.location || "Field Clock-Out" : record.location || "Field Site"}`,
        detail: analysis.distanceFromHqKm !== null ? `${analysis.distanceFromHqKm.toFixed(2)} km from Avenor HQ` : undefined,
        timestamp: `${record.date} · ${analysis.completed ? `Out ${formatExactTime(record.checkOut)}` : `In ${formatExactTime(record.checkIn)}`}`,
        badgeText: !analysis.completed
          ? "Active in Field"
          : hasWarning
            ? "Flagged Discrepancy"
            : record.approvalStatus === "pending"
              ? "Pending Review"
              : record.approvalStatus === "approved"
                ? "Approved"
                : "Shift Pin",
        variant,
        onSelect: () => {
          setSelectedId(record.id)
          setReviewComment("")
        },
      })
    }
    return pins
  }, [filteredItems])

  const activeShiftMapData = useMemo(() => {
    if (!activeItem) {
      return { pins: [] as OsmMapPin[], route: [] as Array<[number, number]> }
    }
    const { record, analysis } = activeItem
    const pins: OsmMapPin[] = []
    const route: Array<[number, number]> = []

    if (analysis.hasStartGps) {
      const lat = record.latitude as number
      const lng = record.longitude as number
      pins.push({
        id: `start-${record.id}`,
        lat,
        lng,
        title: `Check-In · ${record.userName}`,
        subtitle: activeStartPlace?.label || record.location || "Start-of-Shift Site",
        detail: record.location && activeStartPlace?.label && record.location !== activeStartPlace.label
          ? `Reported site: ${record.location}`
          : undefined,
        timestamp: `${record.date} · ${formatExactTime(record.checkIn)}`,
        badgeText: "Start of Shift",
        variant: "start",
      })
      route.push([lat, lng])
    }

    if (record.dutyTimeline && record.dutyTimeline.length > 1) {
      record.dutyTimeline.forEach((evt, idx) => {
        if (typeof evt.latitude === "number" && typeof evt.longitude === "number") {
          // Skip if identical to check-in point at index 0
          if (
            idx === 0 &&
            analysis.hasStartGps &&
            Math.abs(evt.latitude - (record.latitude as number)) < 0.00005 &&
            Math.abs(evt.longitude - (record.longitude as number)) < 0.00005
          ) {
            return
          }
          const modeLabel =
            evt.mode === "emergency_callout"
              ? "Emergency Call-Out"
              : evt.mode === "field_work"
                ? "Field Work"
                : "Office Shift"
          pins.push({
            id: `timeline-${record.id}-${idx}`,
            lat: evt.latitude,
            lng: evt.longitude,
            title: `Stop ${idx + 1}: ${modeLabel}`,
            subtitle: evt.location || "Mid-Shift Transition",
            detail: evt.note || undefined,
            timestamp: formatExactTime(evt.timestamp),
            badgeText: `Transition #${idx + 1}`,
            variant: evt.mode === "emergency_callout" ? "emergency" : "waypoint",
            stepNumber: idx + 1,
          })
          route.push([evt.latitude, evt.longitude])
        }
      })
    }

    if (analysis.completed && analysis.hasEndGps) {
      const lat = record.checkOutLatitude as number
      const lng = record.checkOutLongitude as number
      pins.push({
        id: `end-${record.id}`,
        lat,
        lng,
        title: `Field Clock-Out · ${record.userName}`,
        subtitle: activeEndPlace?.label || record.checkOutLocation || record.location || "End-of-Day Field Site",
        detail:
          record.checkOutLocation && activeEndPlace?.label && record.checkOutLocation !== activeEndPlace.label
            ? `Reported site: ${record.checkOutLocation}`
            : undefined,
        timestamp: `${record.date} · ${formatExactTime(record.checkOut)}`,
        badgeText: "End-of-Day Pin",
        variant: "end",
      })
      route.push([lat, lng])
    }

    return { pins, route }
  }, [activeItem, activeStartPlace, activeEndPlace])

  const handleReviewDecision = async (record: AttendanceRecord, decision: "approved" | "rejected") => {
    if (!profile || readOnly) return
    setSubmitting(true)
    try {
      const comment = reviewComment.trim()
      const categoryLabel = getRecordCategory(record) === "emergency_callout" ? "Emergency Call-Out" : "Field Work"

      await reviewAttendanceApproval(record.id, decision, comment, profile.name)
      await createAuditLog({
        eventType: `${categoryLabel} Inspection`,
        description: `${profile.name} ${decision} ${categoryLabel.toLowerCase()} shift for ${record.userName} (${record.date})${comment ? `: ${comment}` : ""}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: decision === "approved" ? "Field Shift Approved" : "Field Shift Rejected",
        description: `${record.userName}'s field shift on ${record.date} has been marked ${decision}.`,
      })
      setReviewComment("")
      await loadData()
      onReviewed?.()
    } catch (error) {
      toast({
        title: "Review Failed",
        description: error instanceof Error ? error.message : "Could not update shift approval status.",
        variant: "destructive",
      })
    } finally {
      setSubmitting(false)
    }
  }

  const handleVerifyOnChain = async (recordId: string) => {
    setVerifyingId(recordId)
    try {
      const res = await verifyAttendanceRecord(recordId)
      setVerifiedResults((prev) => ({
        ...prev,
        [recordId]: {
          verified: res.verified,
          anchoredOnChain: Boolean(res.anchoredOnChain),
          checkedAt: new Date().toLocaleTimeString(),
        },
      }))
      toast({
        title: res.anchoredOnChain
          ? "Verified on Ethereum Sepolia"
          : res.verified
            ? "SHA-256 Hash Verified"
            : "Integrity Mismatch",
        description: res.anchoredOnChain
          ? "Attendance hash matches the AttendanceRegistry smart contract on Sepolia."
          : res.verified
            ? "Stored payload matches its cryptographic SHA-256 fingerprint."
            : "Warning: Record data did not match its stored cryptographic hash.",
        variant: res.verified ? "default" : "destructive",
      })
    } catch (error) {
      toast({
        title: "Verification Failed",
        description: error instanceof Error ? error.message : "Could not verify record integrity.",
        variant: "destructive",
      })
    } finally {
      setVerifyingId(null)
    }
  }

  return (
    <div className="space-y-4">
      {/* Header & KPI Summary Bar */}
      <Card className="border-slate-200 shadow-none">
        <CardHeader className="pb-4 border-b border-slate-100">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <CardTitle className="text-lg text-navy flex items-center gap-2">
                <Compass className="h-5 w-5 text-steel-blue" />
                Field Shift &amp; End-of-Day GPS Inspector
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                Cross-check end-of-day field GPS coordinates, distance from Avenor HQ, and recorded timestamps against
                claimed field work durations.
                {readOnly && " (Read-only system oversight view)"}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
              <Button
                variant={showTeamMap ? "default" : "outline"}
                size="sm"
                onClick={() => setShowTeamMap((prev) => !prev)}
                className={cn(
                  "whitespace-nowrap shrink-0",
                  showTeamMap && "bg-[#4682B4] hover:bg-[#3A6D99] text-white",
                )}
              >
                <MapIcon className="h-3.5 w-3.5 mr-1.5" />
                {showTeamMap ? "Hide Team Map" : "Live Team Map"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadData()}
                disabled={loading}
                className="whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
                Refresh Shifts
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 mt-4 border-t border-slate-100">
            <button type="button" onClick={() => setQueueView("pending")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">
                Pending End-of-Day Review
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-0.5">{counts.pending}</p>
            </button>
            <button type="button" onClick={() => setQueueView("flagged")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">
                Flagged Discrepancies
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-0.5">{counts.flagged}</p>
            </button>
            <button type="button" onClick={() => setQueueView("active")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">
                Active in Field Now
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-sky-700 mt-0.5">{counts.active}</p>
            </button>
            <button type="button" onClick={() => setQueueView("approved")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">Verified &amp; Approved</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-0.5">{counts.approved}</p>
            </button>
          </div>
        </CardHeader>

        {/* Filter Toolbar */}
        <CardContent className="pt-4">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                {(
                  [
                    { id: "pending", label: `Pending (${counts.pending})` },
                    { id: "flagged", label: `Flagged (${counts.flagged})` },
                    { id: "active", label: `Active (${counts.active})` },
                    { id: "approved", label: "Approved" },
                    { id: "rejected", label: "Rejected" },
                    { id: "all", label: "All" },
                  ] as { id: QueueView; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setQueueView(tab.id)}
                    className={cn(
                      "px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap",
                      queueView === tab.id ? "bg-white text-navy shadow-xs" : "text-slate-600 hover:text-slate-900",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: "all", label: "All Duties" },
                    { id: "field_work", label: "Field Work" },
                    { id: "emergency_callout", label: "Emergency" },
                  ] as { id: DutyFilter; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDutyFilter(tab.id)}
                    className={cn(
                      "px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap",
                      dutyFilter === tab.id ? "bg-white text-navy shadow-xs" : "text-slate-600 hover:text-slate-900",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: "all", label: "All Dates" },
                    { id: "today", label: "Today" },
                    { id: "week", label: "7 Days" },
                  ] as { id: DateFilter; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDateFilter(tab.id)}
                    className={cn(
                      "px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap",
                      dateFilter === tab.id ? "bg-white text-navy shadow-xs" : "text-slate-600 hover:text-slate-900",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative w-full xl:w-64">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search worker, site, date..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Live Accra West OpenStreetMap Team Field Overview */}
      {showTeamMap && !loading && (
        <Card className="border-slate-200 shadow-none">
          <CardHeader className="py-3 px-4 border-b border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm text-navy flex items-center gap-2">
                  <MapIcon className="h-4 w-4 text-[#4682B4]" />
                  Accra West Live Field Operations Map (OpenStreetMap)
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">
                  Showing {teamMapPins.length} GPS-tagged shift{teamMapPins.length === 1 ? "" : "s"} in current filter
                  around ECG Avenor HQ 500m geofence. Click any pin to inspect that worker.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-3">
            <OsmMapView
              pins={teamMapPins}
              showHqGeofence={true}
              height={260}
              emptyMessage="No GPS-tagged field shifts match the current filter."
            />
          </CardContent>
        </Card>
      )}

      {/* Split Master-Detail Inspection Workbench */}
      {loading ? (
        <Card className="border-slate-200 shadow-none">
          <CardContent className="py-16 text-center text-sm text-muted-foreground">
            Loading field shift coordinates and timestamps...
          </CardContent>
        </Card>
      ) : filteredItems.length === 0 ? (
        <Card className="border-slate-200 shadow-none">
          <CardContent className="py-16 text-center">
            <MapPin className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2.5 text-sm font-medium text-navy">
              {queueView === "pending"
                ? "No completed field clock-outs pending inspection"
                : queueView === "flagged"
                  ? "No flagged GPS or duration discrepancies found"
                  : queueView === "active"
                    ? "No staff currently active in the field"
                    : "No matching field shifts"}
            </p>
            <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
              Field shifts remain Active during the workday and enter Pending Approval once the worker completes Field
              Clock-Out with end-of-day GPS coordinates.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Pane: Shift Queue */}
          <Card className="lg:col-span-5 border-slate-200 shadow-none overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
              <span className="text-xs font-semibold text-navy">
                Field Shifts ({filteredItems.length})
              </span>
              <span className="text-[11px] text-muted-foreground">Select a shift to inspect</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {filteredItems.map(({ record, analysis }) => {
                const isSelected = record.id === selectedId
                const isEmergency = getRecordCategory(record) === "emergency_callout"
                const warningFlags = analysis.flags.filter((f) => f.severity === "warning")

                return (
                  <button
                    key={record.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(record.id)
                      setReviewComment("")
                    }}
                    className={cn(
                      "w-full text-left px-4 py-3.5 transition-colors hover:bg-slate-50 focus-visible:outline-none",
                      isSelected ? "bg-blue-50/70" : "bg-white",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-navy truncate">{record.userName}</p>
                        <p className="text-xs text-slate-600 truncate">
                          {record.department.toLowerCase() === "general" ? "General (Unassigned)" : record.department} ·{" "}
                          <span className="font-mono tabular-nums">{record.date}</span>
                        </p>
                      </div>
                      <span
                        className={cn(
                          "text-[11px] font-semibold shrink-0",
                          !analysis.completed
                            ? "text-sky-700"
                            : record.approvalStatus === "pending"
                              ? "text-amber-700"
                              : record.approvalStatus === "approved"
                                ? "text-emerald-700"
                                : record.approvalStatus === "rejected"
                                  ? "text-red-700"
                                  : "text-slate-500",
                        )}
                      >
                        {!analysis.completed
                          ? "Active"
                          : record.approvalStatus === "pending"
                            ? "Pending"
                            : record.approvalStatus === "approved"
                              ? "Approved"
                              : record.approvalStatus === "rejected"
                                ? "Rejected"
                                : "Done"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-2 text-[11px] text-slate-600">
                      <span className={cn("inline-flex items-center gap-1 font-medium", isEmergency ? "text-amber-700" : "text-sky-700")}>
                        {isEmergency ? <Zap className="h-3 w-3" /> : <Briefcase className="h-3 w-3" />}
                        {isEmergency ? "Emergency" : "Field Work"}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatExactTime(record.checkIn)} → {analysis.completed ? formatExactTime(record.checkOut) : "Now"}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-medium text-navy">
                        {formatDurationHm(analysis.netSeconds)}
                      </span>
                      {record.dutyTimeline && record.dutyTimeline.length > 1 && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-steel-blue font-medium">
                            <ArrowRightLeft className="h-3 w-3" />
                            {record.dutyTimeline.length - 1} switch{record.dutyTimeline.length - 1 === 1 ? "" : "es"}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px]">
                      <span className="text-muted-foreground truncate">
                        {record.checkOutLocation || record.location || "Field Site"}
                      </span>
                      {warningFlags.length > 0 ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium shrink-0">
                          <AlertTriangle className="h-3 w-3" />
                          {warningFlags.length} flag{warningFlags.length === 1 ? "" : "s"}
                        </span>
                      ) : analysis.completed && analysis.hasEndGps ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium shrink-0">
                          <CheckCircle2 className="h-3 w-3" />
                          GPS pinned
                        </span>
                      ) : null}
                    </div>
                  </button>
                )
              })}
            </div>
          </Card>

          {/* Right Pane: Deep Inspection Workbench */}
          {activeItem && (
            <Card className="lg:col-span-7 border-slate-200 shadow-none">
              <CardHeader className="pb-4 border-b border-slate-100">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <CardTitle className="text-base text-navy">{activeItem.record.userName}</CardTitle>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-xs text-slate-600">{activeItem.record.department}</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 text-xs font-medium",
                          getRecordCategory(activeItem.record) === "emergency_callout"
                            ? "text-amber-700"
                            : "text-sky-700",
                        )}
                      >
                        {getRecordCategory(activeItem.record) === "emergency_callout" ? (
                          <Zap className="h-3.5 w-3.5" />
                        ) : (
                          <Briefcase className="h-3.5 w-3.5" />
                        )}
                        {getRecordCategory(activeItem.record) === "emergency_callout"
                          ? "Emergency Call-Out"
                          : "Field Work"}
                      </span>
                    </div>
                    <CardDescription className="text-xs mt-1">
                      {activeItem.record.userEmail} · Shift Date:{" "}
                      <span className="font-mono tabular-nums text-navy">{activeItem.record.date}</span>
                    </CardDescription>
                  </div>

                  <div className="shrink-0">
                    {!activeItem.analysis.completed ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700">
                        <Radio className="h-3.5 w-3.5" />
                        Active in Field
                      </span>
                    ) : activeItem.record.approvalStatus === "pending" ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                        Pending Approval
                      </span>
                    ) : activeItem.record.approvalStatus === "approved" ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Approved
                      </span>
                    ) : activeItem.record.approvalStatus === "rejected" ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                        <XCircle className="h-3.5 w-3.5 text-red-600" />
                        Rejected
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-slate-500">Completed</span>
                    )}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="pt-5 space-y-5">
                {/* Automated Verification Verdict */}
                <div
                  className={cn(
                    "rounded-lg border px-4 py-3 text-xs flex flex-col gap-1.5",
                    activeItem.analysis.timeframeStatus.tone === "emerald"
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                      : activeItem.analysis.timeframeStatus.tone === "amber"
                        ? "border-amber-200 bg-amber-50/80 text-amber-950"
                        : "border-slate-200 bg-slate-50 text-slate-700",
                  )}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {activeItem.analysis.timeframeStatus.tone === "emerald" ? (
                      <FileCheck2 className="h-4 w-4 text-emerald-700 shrink-0" />
                    ) : activeItem.analysis.timeframeStatus.tone === "amber" ? (
                      <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                    ) : (
                      <Clock className="h-4 w-4 text-slate-600 shrink-0" />
                    )}
                    <span>{activeItem.analysis.timeframeStatus.label}</span>
                  </div>
                  {activeItem.analysis.flags.length > 0 && (
                    <ul className="list-disc pl-6 space-y-0.5 text-[11px]">
                      {activeItem.analysis.flags.map((f) => (
                        <li key={f.code}>{f.label}</li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Section 1: Claimed Duration vs Recorded Timeframe */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    1. Claimed Duration vs. Recorded Timeframe
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                    <div>
                      <p className="text-muted-foreground">Recorded Check-In</p>
                      <p className="font-mono tabular-nums font-semibold text-navy mt-1">
                        {formatExactTime(activeItem.record.checkIn)}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Field Clock-Out</p>
                      <p className="font-mono tabular-nums font-semibold text-navy mt-1">
                        {activeItem.analysis.completed ? formatExactTime(activeItem.record.checkOut) : "In progress"}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Gross Window</p>
                      <p className="font-mono tabular-nums font-semibold text-navy mt-1">
                        {formatDurationHm(activeItem.analysis.grossSeconds)}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Break Deducted</p>
                      <p className="font-mono tabular-nums font-semibold text-navy mt-1">
                        {formatDurationHm(activeItem.analysis.breakSeconds)}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-slate-200 px-3.5 py-2.5 flex items-center justify-between">
                      <span className="text-slate-600">Net Claimed Field Duration</span>
                      <span className="font-mono tabular-nums text-sm font-bold text-navy">
                        {formatDurationHm(activeItem.analysis.netSeconds)}
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200 px-3.5 py-2.5 flex items-center justify-between">
                      <span className="text-slate-600">
                        Overtime (after {formatScheduleLabel(schedulePolicy.workEndTime)})
                      </span>
                      <span className="font-mono tabular-nums text-sm font-bold text-purple-700">
                        {activeItem.analysis.overtimeSeconds > 0
                          ? formatDurationHm(activeItem.analysis.overtimeSeconds)
                          : "0m"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Section 2: Start vs. End-of-Day Field GPS Coordinates */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      2. Start-of-Shift &amp; End-of-Day Field GPS Audit
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Interactive OpenStreetMap · 500m Avenor HQ Geofence
                    </span>
                  </div>

                  {/* Interactive Shift Route Map */}
                  <OsmMapView
                    pins={activeShiftMapData.pins}
                    routeCoordinates={activeShiftMapData.route}
                    showHqGeofence={true}
                    height={250}
                    emptyMessage="No GPS coordinates captured for this shift."
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {/* Start Pin */}
                    <div className="rounded-lg border border-slate-200 p-3.5 space-y-1.5">
                      <p className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                        Start-of-Shift Site
                      </p>
                      <p className="font-medium text-navy">{activeItem.record.location || "Not specified"}</p>
                      {activeItem.analysis.hasStartGps ? (
                        <>
                          {activeStartPlace && !activeStartPlace.fallback && (
                            <p className="text-[11px] font-medium text-emerald-700">
                              OSM Street / Area: {activeStartPlace.label}
                            </p>
                          )}
                          <p className="font-mono tabular-nums text-[11px] text-slate-600">
                            {(activeItem.record.latitude as number).toFixed(6)},{" "}
                            {(activeItem.record.longitude as number).toFixed(6)}
                          </p>
                          <a
                            href={getOsmExternalUrl(
                              activeItem.record.latitude as number,
                              activeItem.record.longitude as number,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-steel-blue hover:underline"
                          >
                            Open Check-In Pin in OpenStreetMap <ExternalLink className="h-3 w-3" />
                          </a>
                        </>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">No start GPS coordinates captured</p>
                      )}
                    </div>

                    {/* End-of-Day Field Pin */}
                    <div className="rounded-lg border border-slate-200 p-3.5 space-y-1.5">
                      <p className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                        <Navigation className="h-3.5 w-3.5 text-red-600" />
                        End-of-Day Field Clock-Out
                      </p>
                      {activeItem.analysis.completed ? (
                        <>
                          <p className="font-medium text-navy">
                            {activeItem.record.checkOutLocation || activeItem.record.location || "Field Site"}
                          </p>
                          {activeItem.analysis.hasEndGps ? (
                            <>
                              {activeEndPlace && !activeEndPlace.fallback && (
                                <p className="text-[11px] font-medium text-sky-700">
                                  OSM Street / Area: {activeEndPlace.label}
                                </p>
                              )}
                              <p className="font-mono tabular-nums text-[11px] text-sky-800">
                                {(activeItem.record.checkOutLatitude as number).toFixed(6)},{" "}
                                {(activeItem.record.checkOutLongitude as number).toFixed(6)}
                              </p>
                              <a
                                href={getOsmExternalUrl(
                                  activeItem.record.checkOutLatitude as number,
                                  activeItem.record.checkOutLongitude as number,
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:underline"
                              >
                                Verify End-of-Day Pin in OpenStreetMap <ExternalLink className="h-3 w-3" />
                              </a>
                            </>
                          ) : (
                            <p className="text-[11px] text-amber-700 font-medium">
                              No end-of-day GPS pin captured — verify field note manually
                            </p>
                          )}
                        </>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">Awaiting worker&apos;s end-of-day Field Clock-Out</p>
                      )}
                    </div>
                  </div>

                  {/* Spatial Cross-Checks */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2 flex items-center justify-between">
                      <span className="text-slate-600">Distance from Avenor HQ</span>
                      <span className="font-mono tabular-nums font-semibold text-navy">
                        {activeItem.analysis.distanceFromHqKm !== null
                          ? `${activeItem.analysis.distanceFromHqKm.toFixed(2)} km`
                          : "—"}
                      </span>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2 flex items-center justify-between">
                      <span className="text-slate-600">Start → End Displacement</span>
                      <span className="font-mono tabular-nums font-semibold text-navy">
                        {activeItem.analysis.distanceFromStartKm !== null
                          ? activeItem.analysis.distanceFromStartKm < 0.05
                            ? "Same site (< 50m)"
                            : `${activeItem.analysis.distanceFromStartKm.toFixed(2)} km`
                          : "—"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Mid-Shift Duty Timeline (when worker switched between Office / Field / Emergency) */}
                {activeItem.record.dutyTimeline && activeItem.record.dutyTimeline.length > 1 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Mid-Shift Duty Timeline
                      </h3>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-steel-blue">
                        <ArrowRightLeft className="h-3 w-3" />
                        {activeItem.record.dutyTimeline.length - 1} transition
                        {activeItem.record.dutyTimeline.length - 1 === 1 ? "" : "s"} logged
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
                      <ol className="space-y-2.5">
                        {activeItem.record.dutyTimeline.map((evt, idx) => {
                          const isEmergencyEvt = evt.mode === "emergency_callout"
                          const isFieldEvt = evt.mode === "field_work"
                          const EvtIcon = isEmergencyEvt ? Zap : isFieldEvt ? Briefcase : Building2
                          const label = isEmergencyEvt
                            ? "Emergency Call-Out"
                            : isFieldEvt
                              ? "Field Work"
                              : "Office Shift"
                          return (
                            <li key={`${evt.timestamp}-${idx}`} className="flex items-start gap-2.5 text-xs">
                              <span
                                className={cn(
                                  "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border bg-white",
                                  isEmergencyEvt
                                    ? "border-amber-300 text-amber-700"
                                    : isFieldEvt
                                      ? "border-sky-300 text-sky-700"
                                      : "border-slate-300 text-steel-blue",
                                )}
                              >
                                <EvtIcon className="h-3 w-3" />
                              </span>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="font-semibold text-navy">
                                    {idx + 1}. {label}
                                  </span>
                                  <span className="font-mono tabular-nums text-[11px] text-slate-500">
                                    {formatExactTime(evt.timestamp)}
                                  </span>
                                  {evt.location && (
                                    <>
                                      <span className="text-slate-300" aria-hidden="true">·</span>
                                      <span className="text-slate-700">{evt.location}</span>
                                    </>
                                  )}
                                </div>
                                {typeof evt.latitude === "number" && typeof evt.longitude === "number" && (
                                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                    <span className="font-mono tabular-nums text-slate-600">
                                      {evt.latitude.toFixed(6)}, {evt.longitude.toFixed(6)}
                                    </span>
                                    <a
                                      href={getOsmExternalUrl(evt.latitude, evt.longitude)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-medium text-steel-blue hover:underline"
                                    >
                                      Open Pin in OSM <ExternalLink className="h-3 w-3" />
                                    </a>
                                  </div>
                                )}
                                {evt.note && <p className="text-[11px] text-slate-600">{evt.note}</p>}
                              </div>
                            </li>
                          )
                        })}
                      </ol>
                    </div>
                  </div>
                )}

                {/* Section 3: Field Note & Blockchain Proof */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    3. Field Assignment Note &amp; Cryptographic Proof
                  </h3>
                  <div className="rounded-lg border border-slate-200 p-3.5 space-y-3 text-xs">
                    <p className="text-slate-700">
                      <span className="font-semibold text-navy">Route / Fault Note: </span>
                      {activeItem.record.faultNote || "No assignment note attached."}
                    </p>
                    <Separator />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {activeItem.record.txHash ? (
                          <a
                            href={`https://sepolia.etherscan.io/tx/${activeItem.record.txHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-emerald-700 hover:underline"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Clock-In Sepolia Tx <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                            SHA-256 Hash Recorded
                          </span>
                        )}
                        {activeItem.record.checkOutTxHash && (
                          <a
                            href={`https://sepolia.etherscan.io/tx/${activeItem.record.checkOutTxHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-sky-700 hover:underline"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Field Out Sepolia Tx <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        disabled={verifyingId === activeItem.record.id}
                        onClick={() => void handleVerifyOnChain(activeItem.record.id)}
                      >
                        {verifyingId === activeItem.record.id ? (
                          <>
                            <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
                            Verifying...
                          </>
                        ) : (
                          "Verify Integrity"
                        )}
                      </Button>
                    </div>

                    {verifiedResults[activeItem.record.id] && (
                      <p
                        className={cn(
                          "text-[11px] font-medium",
                          verifiedResults[activeItem.record.id].verified ? "text-emerald-700" : "text-red-700",
                        )}
                      >
                        {verifiedResults[activeItem.record.id].anchoredOnChain
                          ? `Confirmed on Ethereum Sepolia at ${verifiedResults[activeItem.record.id].checkedAt}.`
                          : verifiedResults[activeItem.record.id].verified
                            ? `SHA-256 record integrity verified at ${verifiedResults[activeItem.record.id].checkedAt}.`
                            : "Integrity mismatch detected — do not approve until investigated."}
                      </p>
                    )}
                  </div>
                </div>

                {/* Prior Review Audit */}
                {activeItem.record.approvedBy && activeItem.record.approvalStatus !== "pending" && (
                  <p className="text-xs text-muted-foreground">
                    Reviewed by <span className="font-semibold text-navy">{activeItem.record.approvedBy}</span>
                    {activeItem.record.approvalComment ? ` · "${activeItem.record.approvalComment}"` : ""}
                  </p>
                )}

                {/* Section 4: Supervisor Sign-Off Controls */}
                {!readOnly &&
                  activeItem.analysis.completed &&
                  (activeItem.record.approvalStatus === "pending" ||
                    activeItem.record.approvalStatus === "not_required") && (
                    <div className="pt-2 border-t border-slate-100 space-y-3">
                      <Input
                        placeholder="Supervisor verification remarks (e.g., Dansoman GPS & 8h field duration verified)..."
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        className="h-9 text-xs"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white"
                          disabled={submitting}
                          onClick={() => void handleReviewDecision(activeItem.record, "approved")}
                        >
                          <CheckCircle2 className="mr-1.5 h-4 w-4" />
                          Approve Field Shift
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-red-300 text-red-700 hover:bg-red-50"
                          disabled={submitting}
                          onClick={() => void handleReviewDecision(activeItem.record, "rejected")}
                        >
                          <XCircle className="mr-1.5 h-4 w-4" />
                          Dismiss / Reject Shift
                        </Button>
                      </div>
                    </div>
                  )}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
