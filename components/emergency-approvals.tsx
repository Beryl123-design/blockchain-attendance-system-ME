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
  AlertCircle,
  Navigation,
  Radio,
  Map as MapIcon,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { toast } from "@/components/ui/use-toast"
import {
  getAttendanceRecords,
  reviewAttendanceApproval,
  createAuditLog,
  type AttendanceRecord,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { OsmMapView, type OsmMapPin } from "@/components/osm-map-view"
import { getOsmExternalUrl, useReverseGeocode } from "@/lib/osm-geocoder"

function OsmAddressBadge({ lat, lng, tone = "emerald" }: { lat?: number; lng?: number; tone?: "emerald" | "sky" }) {
  const { place } = useReverseGeocode(lat, lng, typeof lat === "number" && typeof lng === "number")
  if (!place || place.fallback) return null
  return (
    <p
      className={cn(
        "text-[11px] font-medium",
        tone === "emerald" ? "text-emerald-700" : "text-sky-700",
      )}
    >
      OSM Area: {place.label}
    </p>
  )
}

interface FieldApprovalQueueProps {
  departmentFilter?: string
  onReviewed?: () => void
}

type QueueView = "pending" | "active" | "approved" | "rejected" | "all"
type DutyFilter = "all" | "field_work" | "emergency_callout"
type DateFilter = "all" | "today" | "week"

function isFieldOrCalloutRecord(record: AttendanceRecord): boolean {
  return (
    record.dutyMode === "field_work" ||
    record.status === "field_work" ||
    record.dutyMode === "emergency_callout" ||
    record.status === "emergency" ||
    record.clockOutMethod === "field" ||
    record.approvalStatus === "pending" ||
    record.approvalStatus === "approved" ||
    record.approvalStatus === "rejected"
  )
}

function getRecordCategory(record: AttendanceRecord): "field_work" | "emergency_callout" {
  if (record.dutyMode === "emergency_callout" || record.status === "emergency") {
    return "emergency_callout"
  }
  return "field_work"
}

function isShiftCompleted(record: AttendanceRecord): boolean {
  return Boolean(record.checkOut) || record.status === "out"
}

function formatExactTimestamp(iso: string | null): string {
  if (!iso) return "Active"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}

function formatDurationBetween(startIso: string, endIso: string | null, breakSec: number): string {
  const startMs = new Date(startIso).getTime()
  const endMs = endIso ? new Date(endIso).getTime() : Date.now()
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return "—"
  const diff = Math.max(0, Math.floor((endMs - startMs) / 1000) - (breakSec || 0))
  const h = Math.floor(diff / 3600)
  const m = Math.floor((diff % 3600) / 60)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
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

function getTimeframeCheck(record: AttendanceRecord): { label: string; tone: "neutral" | "amber" | "emerald" } {
  if (!record.checkOut) {
    return { label: "In Progress — Awaiting Field Clock-Out", tone: "neutral" }
  }
  const start = new Date(record.checkIn)
  const end = new Date(record.checkOut)
  const netHours = Math.max(0, (end.getTime() - start.getTime()) / 1000 - (record.totalBreakTime || 0)) / 3600
  const startHour = start.getHours()
  const endHour = end.getHours()

  if (startHour < 7 || endHour >= 19 || record.overtime > 0) {
    return { label: "Includes After-Hours / Overtime", tone: "amber" }
  }
  if (netHours < 0.25) {
    return { label: "Short Duration — Verify Log", tone: "amber" }
  }
  return { label: "Within Standard ECG Window", tone: "emerald" }
}

export function FieldApprovalQueue({ departmentFilter, onReviewed }: FieldApprovalQueueProps) {
  const { profile } = useAuth()
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [queueView, setQueueView] = useState<QueueView>("pending")
  const [dutyFilter, setDutyFilter] = useState<DutyFilter>("all")
  const [dateFilter, setDateFilter] = useState<DateFilter>("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [comments, setComments] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [submittingId, setSubmittingId] = useState<string | null>(null)
  const [openMapIds, setOpenMapIds] = useState<Record<string, boolean>>({})

  const loadRecords = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const res = await getAttendanceRecords({ allUsers: true })
      const fieldRecords = res.records.filter((r) => {
        if (!isFieldOrCalloutRecord(r)) return false
        if (
          departmentFilter &&
          profile.role === "supervisor" &&
          r.department.toLowerCase() !== departmentFilter.toLowerCase()
        ) {
          return false
        }
        return true
      })
      setRecords(fieldRecords)
    } catch (error) {
      console.error("Failed to load field shift review queue:", error)
      toast({
        title: "Sync Error",
        description: "Could not load field shift GPS and approval records.",
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }, [profile, departmentFilter])

  useEffect(() => {
    void loadRecords()
  }, [loadRecords])

  const handleReview = async (record: AttendanceRecord, decision: "approved" | "rejected") => {
    if (!profile) return
    setSubmittingId(record.id)
    try {
      const comment = (comments[record.id] || "").trim()
      const categoryLabel =
        getRecordCategory(record) === "emergency_callout" ? "Emergency Call-Out" : "Field Work"

      await reviewAttendanceApproval(record.id, decision, comment, profile.name)
      await createAuditLog({
        eventType: `${categoryLabel} Review`,
        description: `${profile.name} ${decision} ${categoryLabel.toLowerCase()} shift for ${record.userName} (${record.date})${comment ? `: ${comment}` : ""}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: decision === "approved" ? `${categoryLabel} Shift Approved` : `${categoryLabel} Shift Rejected`,
        description: `${record.userName}'s completed shift on ${record.date} has been marked ${decision}.`,
      })
      setComments((prev) => {
        const next = { ...prev }
        delete next[record.id]
        return next
      })
      await loadRecords()
      onReviewed?.()
    } catch (error) {
      toast({
        title: "Review Failed",
        description: error instanceof Error ? error.message : "Could not save review decision.",
        variant: "destructive",
      })
    } finally {
      setSubmittingId(null)
    }
  }

  const counts = useMemo(() => {
    let pendingEndOfDay = 0
    let activeInField = 0
    let approved = 0
    let rejected = 0

    for (const r of records) {
      if (!isShiftCompleted(r)) {
        activeInField++
      } else if (r.approvalStatus === "pending") {
        pendingEndOfDay++
      } else if (r.approvalStatus === "approved") {
        approved++
      } else if (r.approvalStatus === "rejected") {
        rejected++
      }
    }

    return { pendingEndOfDay, activeInField, approved, rejected }
  }, [records])

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const todayStr = new Date().toISOString().split("T")[0]
    const sevenDaysAgo = new Date()
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)

    return records.filter((r) => {
      const completed = isShiftCompleted(r)
      if (queueView === "pending" && !(completed && r.approvalStatus === "pending")) return false
      if (queueView === "active" && completed) return false
      if (queueView === "approved" && r.approvalStatus !== "approved") return false
      if (queueView === "rejected" && r.approvalStatus !== "rejected") return false

      if (dutyFilter !== "all" && getRecordCategory(r) !== dutyFilter) return false

      if (dateFilter === "today" && r.date !== todayStr) return false
      if (dateFilter === "week" && new Date(r.date) < sevenDaysAgo) return false

      if (q) {
        const haystack = [
          r.userName,
          r.userEmail,
          r.department,
          r.location || "",
          r.checkOutLocation || "",
          r.faultNote || "",
          r.date,
        ]
          .join(" ")
          .toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [records, queueView, dutyFilter, dateFilter, searchQuery])

  return (
    <Card className="border-slate-200 shadow-none">
      <CardHeader className="pb-4 border-b border-slate-100">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <CardTitle className="text-lg text-navy">End-of-Day Field Shift &amp; GPS Review</CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Compare start and end-of-day GPS coordinates, shift timestamps, and Sepolia on-chain proofs once field
              staff complete Field Clock-Out
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadRecords()}
            disabled={loading}
            className="self-start lg:self-auto whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh Queue
          </Button>
        </div>

        {/* Summary KPI Strip (tabular numerals, clean dividers) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 mt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setQueueView("pending")}
            className="text-left group focus-visible:outline-none"
          >
            <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">
              End-of-Day Pending Review
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-0.5">
              {counts.pendingEndOfDay}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setQueueView("active")}
            className="text-left group focus-visible:outline-none"
          >
            <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">
              Currently Active in Field
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-sky-700 mt-0.5">{counts.activeInField}</p>
          </button>
          <button
            type="button"
            onClick={() => setQueueView("approved")}
            className="text-left group focus-visible:outline-none"
          >
            <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">Approved Shifts</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-0.5">{counts.approved}</p>
          </button>
          <button
            type="button"
            onClick={() => setQueueView("rejected")}
            className="text-left group focus-visible:outline-none"
          >
            <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">Rejected Shifts</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-0.5">{counts.rejected}</p>
          </button>
        </div>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {/* Filter Toolbar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Primary Queue Status Tabs */}
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(
                [
                  { id: "pending", label: `Pending Review (${counts.pendingEndOfDay})` },
                  { id: "active", label: `Active in Field (${counts.activeInField})` },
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
                    "px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap",
                    queueView === tab.id
                      ? "bg-white text-navy shadow-xs"
                      : "text-slate-600 hover:text-slate-900",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Duty Type Filter */}
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: "all", label: "All Types" },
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
                    dutyFilter === tab.id
                      ? "bg-white text-navy shadow-xs"
                      : "text-slate-600 hover:text-slate-900",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Date Window Filter */}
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
                    dateFilter === tab.id
                      ? "bg-white text-navy shadow-xs"
                      : "text-slate-600 hover:text-slate-900",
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
              placeholder="Search staff, site, date..."
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        {/* Queue List */}
        {loading ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            Loading field shift GPS coordinates and timestamps...
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 py-12 text-center px-4">
            <MapPin className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2.5 text-sm font-medium text-navy">
              {queueView === "pending"
                ? "No completed field clock-outs awaiting review"
                : queueView === "active"
                  ? "No staff currently active in the field"
                  : "No matching field shifts"}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {queueView === "pending"
                ? "Field shifts stay Active during the workday and automatically appear here once the worker completes Field Clock-Out."
                : "Try switching the view filter or date range to inspect earlier field records."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white">
            {filteredRecords.map((record) => {
              const category = getRecordCategory(record)
              const isEmergency = category === "emergency_callout"
              const completed = isShiftCompleted(record)
              const isPending = completed && record.approvalStatus === "pending"
              const canReview = completed && (record.approvalStatus === "pending" || record.approvalStatus === "not_required")

              const hasInGps = typeof record.latitude === "number" && typeof record.longitude === "number"
              const hasOutGps =
                typeof record.checkOutLatitude === "number" && typeof record.checkOutLongitude === "number"
              const distanceKm =
                hasInGps && hasOutGps
                  ? haversineKm(
                      record.latitude as number,
                      record.longitude as number,
                      record.checkOutLatitude as number,
                      record.checkOutLongitude as number,
                    )
                  : null
              const timeCheck = getTimeframeCheck(record)

              return (
                <div key={record.id} className="p-4 sm:p-5 space-y-4">
                  {/* Top Header Row: Staff Identity & Status */}
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-semibold text-navy">{record.userName}</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-xs text-slate-600">{record.department}</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 text-xs font-medium",
                            isEmergency ? "text-amber-700" : "text-sky-700",
                          )}
                        >
                          {isEmergency ? <Zap className="h-3.5 w-3.5" /> : <Briefcase className="h-3.5 w-3.5" />}
                          {isEmergency ? "Emergency Call-Out" : "Field Work"}
                        </span>
                        {record.clockOutMethod === "field" && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span className="text-xs text-slate-600">Field Clock-Out</span>
                          </>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {record.userEmail} · Shift Date: <span className="font-mono tabular-nums">{record.date}</span>
                      </p>
                    </div>

                    <div className="shrink-0">
                      {!completed ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700">
                          <Radio className="h-3.5 w-3.5 text-sky-600" />
                          Active in Field
                        </span>
                      ) : record.approvalStatus === "pending" ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                          <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                          Pending Approval
                        </span>
                      ) : record.approvalStatus === "approved" ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          Approved
                        </span>
                      ) : record.approvalStatus === "rejected" ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                          <XCircle className="h-3.5 w-3.5 text-red-600" />
                          Rejected
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-slate-500">Completed</span>
                      )}
                    </div>
                  </div>

                  {/* Verification Grid: Timeframe + Start GPS + End-of-Day Field GPS */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs bg-slate-50/80 border border-slate-100 rounded-lg p-3.5">
                    {/* Column 1: Shift Timestamps & Hours */}
                    <div className="space-y-1.5">
                      <span className="font-semibold text-slate-600 inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-steel-blue" />
                        Claimed Timeframe
                      </span>
                      <div className="space-y-0.5 font-mono tabular-nums text-navy">
                        <p>
                          <span className="text-slate-500 font-sans">In:</span> {formatExactTimestamp(record.checkIn)}
                        </p>
                        <p>
                          <span className="text-slate-500 font-sans">Out:</span>{" "}
                          {formatExactTimestamp(record.checkOut)}
                        </p>
                      </div>
                      <p className="text-slate-600 tabular-nums">
                        Net Worked:{" "}
                        <strong className="text-navy">
                          {formatDurationBetween(record.checkIn, record.checkOut, record.totalBreakTime)}
                        </strong>
                        {record.overtime > 0 && (
                          <span className="text-purple-700 ml-1.5">
                            (+{Math.round(record.overtime / 60)}m OT)
                          </span>
                        )}
                      </p>
                      <p
                        className={cn(
                          "text-[11px] font-medium",
                          timeCheck.tone === "emerald"
                            ? "text-emerald-700"
                            : timeCheck.tone === "amber"
                              ? "text-amber-700"
                              : "text-slate-500",
                        )}
                      >
                        {timeCheck.label}
                      </p>
                    </div>

                    {/* Column 2: Check-In Location & GPS */}
                    <div className="space-y-1.5">
                      <span className="font-semibold text-slate-600 inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                        Start-of-Shift Location
                      </span>
                      <p className="text-navy font-medium">{record.location || "Not specified"}</p>
                      {hasInGps ? (
                        <div className="space-y-1">
                          <OsmAddressBadge lat={record.latitude} lng={record.longitude} tone="emerald" />
                          <p className="font-mono tabular-nums text-[11px] text-slate-600">
                            {(record.latitude as number).toFixed(5)}, {(record.longitude as number).toFixed(5)}
                          </p>
                          <a
                            href={getOsmExternalUrl(record.latitude as number, record.longitude as number)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-steel-blue hover:underline"
                          >
                            View Check-In Pin in OSM <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">No start GPS coordinates captured</p>
                      )}
                    </div>

                    {/* Column 3: End-of-Day Field Clock-Out GPS */}
                    <div className="space-y-1.5">
                      <span className="font-semibold text-slate-600 inline-flex items-center gap-1.5">
                        <Navigation className="h-3.5 w-3.5 text-red-600" />
                        End-of-Day Field Clock-Out
                      </span>
                      {completed ? (
                        <>
                          <p className="text-navy font-medium">
                            {record.checkOutLocation || record.location || "Field Site"}
                          </p>
                          {hasOutGps ? (
                            <div className="space-y-1">
                              <OsmAddressBadge
                                lat={record.checkOutLatitude}
                                lng={record.checkOutLongitude}
                                tone="sky"
                              />
                              <p className="font-mono tabular-nums text-[11px] text-sky-800">
                                {(record.checkOutLatitude as number).toFixed(5)},{" "}
                                {(record.checkOutLongitude as number).toFixed(5)}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                <a
                                  href={getOsmExternalUrl(
                                    record.checkOutLatitude as number,
                                    record.checkOutLongitude as number,
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:underline"
                                >
                                  Verify End-of-Day Pin in OSM <ExternalLink className="h-3 w-3" />
                                </a>
                                {distanceKm !== null && (
                                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                                    {distanceKm < 0.1
                                      ? "Same site (<0.1 km)"
                                      : `${distanceKm.toFixed(2)} km from start`}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <p className="text-[11px] text-amber-700 font-medium">
                              No end-of-day GPS pin — verify site note manually
                            </p>
                          )}
                        </>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          Pending worker&apos;s end-of-day Field Clock-Out
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Interactive OpenStreetMap Shift Preview Toggle */}
                  {(hasInGps || hasOutGps) && (
                    <div className="space-y-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs border-[#4682B4]/40 text-navy hover:bg-sky-50"
                        onClick={() =>
                          setOpenMapIds((prev) => ({
                            ...prev,
                            [record.id]: !prev[record.id],
                          }))
                        }
                      >
                        <MapIcon className="h-3.5 w-3.5 mr-1.5 text-[#4682B4]" />
                        {openMapIds[record.id] ? "Hide OpenStreetMap Route" : "Inspect GPS Route on OpenStreetMap"}
                      </Button>

                      {openMapIds[record.id] &&
                        (() => {
                          const pins: OsmMapPin[] = []
                          const route: Array<[number, number]> = []
                          if (hasInGps) {
                            const lat = record.latitude as number
                            const lng = record.longitude as number
                            pins.push({
                              id: `app-in-${record.id}`,
                              lat,
                              lng,
                              title: `Check-In · ${record.userName}`,
                              subtitle: record.location || "Start-of-Shift Site",
                              timestamp: `${record.date} · ${formatExactTimestamp(record.checkIn)}`,
                              badgeText: "Start of Shift",
                              variant: "start",
                            })
                            route.push([lat, lng])
                          }
                          if (record.dutyTimeline && record.dutyTimeline.length > 1) {
                            record.dutyTimeline.forEach((evt, idx) => {
                              if (typeof evt.latitude === "number" && typeof evt.longitude === "number") {
                                if (
                                  idx === 0 &&
                                  hasInGps &&
                                  Math.abs(evt.latitude - (record.latitude as number)) < 0.00005 &&
                                  Math.abs(evt.longitude - (record.longitude as number)) < 0.00005
                                ) {
                                  return
                                }
                                pins.push({
                                  id: `app-mid-${record.id}-${idx}`,
                                  lat: evt.latitude,
                                  lng: evt.longitude,
                                  title: `Mid-Shift Stop ${idx + 1}`,
                                  subtitle: evt.location || evt.mode,
                                  timestamp: formatExactTimestamp(evt.timestamp),
                                  variant: evt.mode === "emergency_callout" ? "emergency" : "waypoint",
                                  stepNumber: idx + 1,
                                })
                                route.push([evt.latitude, evt.longitude])
                              }
                            })
                          }
                          if (completed && hasOutGps) {
                            const lat = record.checkOutLatitude as number
                            const lng = record.checkOutLongitude as number
                            pins.push({
                              id: `app-out-${record.id}`,
                              lat,
                              lng,
                              title: `Field Clock-Out · ${record.userName}`,
                              subtitle: record.checkOutLocation || record.location || "End-of-Day Site",
                              timestamp: `${record.date} · ${formatExactTimestamp(record.checkOut)}`,
                              badgeText: "End-of-Day Pin",
                              variant: "end",
                            })
                            route.push([lat, lng])
                          }

                          return (
                            <OsmMapView
                              pins={pins}
                              routeCoordinates={route}
                              showHqGeofence={true}
                              height={220}
                            />
                          )
                        })()}
                    </div>
                  )}

                  {/* Secondary Meta Row: Assignment Note & On-Chain Proof */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                    <div className="text-slate-700">
                      {record.faultNote ? (
                        <span>
                          <span className="font-medium text-slate-900">
                            {isEmergency ? "Dispatch Note:" : "Field Route Note:"}
                          </span>{" "}
                          {record.faultNote}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">No field note attached</span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 shrink-0">
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {record.txHash ? (
                          <a
                            href={`https://sepolia.etherscan.io/tx/${record.txHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono hover:underline inline-flex items-center gap-1"
                          >
                            Clock-In Tx <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          "SHA-256 Verified"
                        )}
                      </span>
                      {record.checkOutTxHash && (
                        <a
                          href={`https://sepolia.etherscan.io/tx/${record.checkOutTxHash}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-sky-700 hover:underline inline-flex items-center gap-1"
                        >
                          Field Out Tx <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  {record.approvedBy && !isPending && (
                    <p className="text-xs text-muted-foreground">
                      Reviewed by <span className="font-medium text-navy">{record.approvedBy}</span>
                      {record.approvalComment ? ` · "${record.approvalComment}"` : ""}
                    </p>
                  )}

                  {/* One-Pass Supervisor Review Controls (only after Field Clock-Out is completed) */}
                  {canReview && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                      <Input
                        placeholder={
                          isEmergency
                            ? "Optional verification note (e.g., Outage GPS and timeframe confirmed)..."
                            : "Optional verification note (e.g., Meter route GPS and hours verified)..."
                        }
                        value={comments[record.id] || ""}
                        onChange={(e) => setComments((prev) => ({ ...prev, [record.id]: e.target.value }))}
                        className="h-9 text-xs flex-1"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap"
                          disabled={submittingId === record.id}
                          onClick={() => void handleReview(record, "approved")}
                        >
                          <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                          Approve Shift
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-red-300 text-red-700 hover:bg-red-50 whitespace-nowrap"
                          disabled={submittingId === record.id}
                          onClick={() => void handleReview(record, "rejected")}
                        >
                          <XCircle className="mr-1.5 h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export const EmergencyApprovals = FieldApprovalQueue
