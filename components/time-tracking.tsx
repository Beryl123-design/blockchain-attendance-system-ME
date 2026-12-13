"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import {
  Clock,
  Coffee,
  LogOut,
  Play,
  ShieldCheck,
  ExternalLink,
  MapPin,
  Navigation,
  Briefcase,
  Building2,
  Zap,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Timer,
  RotateCcw,
  ArrowRightLeft,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { toast } from "@/components/ui/use-toast"
import {
  getAttendanceRecords,
  recordAttendance,
  createAuditLog,
  getSchedulePolicy,
  DEFAULT_SCHEDULE_POLICY,
  type AttendanceDutyMode,
  type AttendanceApprovalStatus,
  type AttendanceRecord,
  type DutyTimelineEvent,
  type SchedulePolicy,
} from "@/lib/api-client"
import {
  calculateShiftMetrics,
  getScheduleBoundaries,
  formatScheduleTime12h,
  DEFAULT_DESIGNATED_BREAK_SECONDS,
} from "@/lib/attendance-utils"
import { useAuth } from "@/components/auth-provider"
import { OsmMapView } from "@/components/osm-map-view"
import { reverseGeocodeCoords, useReverseGeocode } from "@/lib/osm-geocoder"

interface TimeTrackingProps {
  employeeRole: "executive" | "department_head" | "employee" | "supervisor" | "hr" | "admin"
  onAttendanceChange?: () => void
  officeOnly?: boolean
}

type ShiftStatus = "out" | "in" | "field_work" | "emergency" | "break" | "overtime"

const DUTY_META: Record<
  AttendanceDutyMode,
  { label: string; shortDesc: string; icon: typeof Building2; accentText: string; activeSurface: string }
> = {
  office: {
    label: "Office Shift",
    shortDesc: "Avenor HQ · 8 AM – 5 PM",
    icon: Building2,
    accentText: "text-steel-blue",
    activeSurface: "border-steel-blue bg-blue-50/70 text-navy",
  },
  field_work: {
    label: "Field Work",
    shortDesc: "Meter reading · Field clock-out",
    icon: Briefcase,
    accentText: "text-sky-700",
    activeSurface: "border-sky-600 bg-sky-50/70 text-sky-950",
  },
  emergency_callout: {
    label: "Emergency Call-Out",
    shortDesc: "24/7 outage dispatch",
    icon: Zap,
    accentText: "text-amber-700",
    activeSurface: "border-amber-600 bg-amber-50/70 text-amber-950",
  },
}

const GRACE_MINUTES: Record<TimeTrackingProps["employeeRole"], number> = {
  executive: 30,
  department_head: 30,
  admin: 30,
  hr: 20,
  supervisor: 20,
  employee: 15,
}

function formatClockDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(s / 3600)
  const minutes = Math.floor((s % 3600) / 60)
  const secs = s % 60
  return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
}

function formatReadableDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(s / 3600)
  const minutes = Math.floor((s % 3600) / 60)
  if (hours === 0) return `${minutes}m`
  return `${hours}h ${minutes}m`
}

function formatTimeShort(date: Date | null): string {
  if (!date) return "—"
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}

function formatScheduleTime(time24: string): string {
  return formatScheduleTime12h(time24)
}

function parseManualCoord(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num < min || num > max) return null
  return Math.round(num * 1_000_000) / 1_000_000
}

export function TimeTracking({ employeeRole, onAttendanceChange, officeOnly = false }: TimeTrackingProps) {
  const { profile } = useAuth()
  const [initializing, setInitializing] = useState(true)
  const [status, setStatus] = useState<ShiftStatus>("out")
  const [selectedDutyMode, setSelectedDutyMode] = useState<AttendanceDutyMode>("office")
  const [activeDutyMode, setActiveDutyMode] = useState<AttendanceDutyMode>("office")
  const [schedulePolicy, setSchedulePolicy] = useState<SchedulePolicy>(DEFAULT_SCHEDULE_POLICY)

  // Active shift state
  const [currentRecordId, setCurrentRecordId] = useState<string | null>(null)
  const [checkInTime, setCheckInTime] = useState<Date | null>(null)
  const [breakStartTime, setBreakStartTime] = useState<Date | null>(null)
  const [totalBreakTime, setTotalBreakTime] = useState(0)
  const [overtimeStartTime, setOvertimeStartTime] = useState<Date | null>(null)
  const [elapsedTime, setElapsedTime] = useState(0)
  const [liveOvertimeSeconds, setLiveOvertimeSeconds] = useState(0)
  const [breakTimeLeft, setBreakTimeLeft] = useState(3600)
  const [recordHash, setRecordHash] = useState<string | null>(null)
  const [recordTxHash, setRecordTxHash] = useState<string | null>(null)
  const [approvalStatus, setApprovalStatus] = useState<AttendanceApprovalStatus>("not_required")
  const [dutyTimeline, setDutyTimeline] = useState<DutyTimelineEvent[]>([])

  // Completed shift receipt (shown cleanly right after clocking out)
  const [completedShift, setCompletedShift] = useState<AttendanceRecord | null>(null)

  // Check-in form fields
  const [locationInput, setLocationInput] = useState("Avenor Office")
  const [latitude, setLatitude] = useState<number | null>(null)
  const [longitude, setLongitude] = useState<number | null>(null)
  const [faultNote, setFaultNote] = useState("")
  const [capturingGps, setCapturingGps] = useState(false)
  const [gpsError, setGpsError] = useState<string | null>(null)

  // Mid-shift duty switch modal state
  const [switchDutyDialogOpen, setSwitchDutyDialogOpen] = useState(false)
  const [switchTargetMode, setSwitchTargetMode] = useState<AttendanceDutyMode>("field_work")
  const [switchLocationInput, setSwitchLocationInput] = useState("")
  const [switchLatitude, setSwitchLatitude] = useState<number | null>(null)
  const [switchLongitude, setSwitchLongitude] = useState<number | null>(null)
  const [switchNoteInput, setSwitchNoteInput] = useState("")
  const [capturingSwitchGps, setCapturingSwitchGps] = useState(false)
  const [switchGpsError, setSwitchGpsError] = useState<string | null>(null)

  // Live OpenStreetMap reverse-geocoded place labels for captured GPS coordinates
  const { place: checkInOsmPlace } = useReverseGeocode(latitude, longitude, latitude !== null && longitude !== null)
  const { place: switchOsmPlace } = useReverseGeocode(
    switchLatitude,
    switchLongitude,
    switchLatitude !== null && switchLongitude !== null,
  )

  // Clock-out modal state
  const [clockOutDialogOpen, setClockOutDialogOpen] = useState(false)
  const [clockOutMethod, setClockOutMethod] = useState<"office" | "field">("office")
  const [checkOutLocationInput, setCheckOutLocationInput] = useState("")
  const [checkOutLatitude, setCheckOutLatitude] = useState<number | null>(null)
  const [checkOutLongitude, setCheckOutLongitude] = useState<number | null>(null)
  const [showManualCoords, setShowManualCoords] = useState(false)
  const [manualOutLat, setManualOutLat] = useState("")
  const [manualOutLng, setManualOutLng] = useState("")
  const [checkOutNoteInput, setCheckOutNoteInput] = useState("")
  const [capturingCheckOutGps, setCapturingCheckOutGps] = useState(false)
  const [checkOutGpsError, setCheckOutGpsError] = useState<string | null>(null)
  const [confirmPostCloseOvertime, setConfirmPostCloseOvertime] = useState(true)
  const { place: checkOutOsmPlace } = useReverseGeocode(
    checkOutLatitude,
    checkOutLongitude,
    checkOutLatitude !== null && checkOutLongitude !== null,
  )

  const [currentDateLabel, setCurrentDateLabel] = useState("")
  const [busy, setBusy] = useState(false)

  // Guard so automatic break grace-period expiry never fires repeatedly
  const breakAutoEndTriggeredRef = useRef(false)

  useEffect(() => {
    setCurrentDateLabel(
      new Date().toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      }),
    )
  }, [])

  useEffect(() => {
    const fetchInitialData = async () => {
      if (!profile) {
        setInitializing(false)
        return
      }
      setInitializing(true)
      try {
        const [policy, response] = await Promise.all([
          getSchedulePolicy().catch(() => DEFAULT_SCHEDULE_POLICY),
          getAttendanceRecords({ userId: profile.uid }),
        ])
        setSchedulePolicy(policy)

        const records = response.records || []
        const ongoingRecord = records.find((record) => !record.checkOut && record.status !== "out")
        if (ongoingRecord) {
          const restoredDuty: AttendanceDutyMode =
            ongoingRecord.dutyMode ||
            (ongoingRecord.status === "field_work"
              ? "field_work"
              : ongoingRecord.status === "emergency"
                ? "emergency_callout"
                : "office")
          const restoredCheckIn = new Date(ongoingRecord.checkIn)
          setCurrentRecordId(ongoingRecord.id)
          setCheckInTime(restoredCheckIn)
          setElapsedTime(Math.max(0, Math.floor((Date.now() - restoredCheckIn.getTime()) / 1000)))
          setRecordHash(ongoingRecord.blockchainHash || null)
          setRecordTxHash(ongoingRecord.txHash || null)
          setActiveDutyMode(restoredDuty)
          setSelectedDutyMode(restoredDuty)
          const restoredTimeline: DutyTimelineEvent[] =
            ongoingRecord.dutyTimeline && ongoingRecord.dutyTimeline.length > 0
              ? ongoingRecord.dutyTimeline
              : [
                  {
                    mode: restoredDuty,
                    timestamp: ongoingRecord.checkIn,
                    location: ongoingRecord.location || (restoredDuty === "office" ? "Avenor Office" : null),
                    latitude: ongoingRecord.latitude ?? null,
                    longitude: ongoingRecord.longitude ?? null,
                    note: ongoingRecord.faultNote || null,
                  },
                ]
          const latestSegment = restoredTimeline[restoredTimeline.length - 1]
          setDutyTimeline(restoredTimeline)
          setLocationInput(ongoingRecord.location || (restoredDuty === "office" ? "Avenor Office" : ""))
          setLatitude(ongoingRecord.latitude ?? null)
          setLongitude(ongoingRecord.longitude ?? null)
          setFaultNote(ongoingRecord.faultNote || "")
          setApprovalStatus(ongoingRecord.approvalStatus || "not_required")
          setClockOutMethod(restoredDuty === "office" ? "office" : "field")
          setCheckOutLocationInput(
            latestSegment?.location || ongoingRecord.location || (restoredDuty === "office" ? "Avenor Office" : ""),
          )
          setCheckOutNoteInput(ongoingRecord.faultNote || "")
          setCompletedShift(null)

          const restoredStatus: ShiftStatus =
            ongoingRecord.status === "break"
              ? "break"
              : ongoingRecord.status === "overtime"
                ? "overtime"
                : ongoingRecord.status === "field_work"
                  ? "field_work"
                  : ongoingRecord.status === "emergency"
                    ? "emergency"
                    : "in"
          setStatus(restoredStatus)
          setBreakStartTime(ongoingRecord.breakStartTime ? new Date(ongoingRecord.breakStartTime) : null)
          setTotalBreakTime(ongoingRecord.totalBreakTime || 0)
          setOvertimeStartTime(ongoingRecord.overtimeStartTime ? new Date(ongoingRecord.overtimeStartTime) : null)
        } else {
          const todayStr = new Date().toISOString().split("T")[0]
          const todaysCompleted = records.find((r) => r.date === todayStr && (r.checkOut || r.status === "out"))
          if (todaysCompleted) {
            setCompletedShift(todaysCompleted)
          }
        }
      } catch (error) {
        console.error("Error fetching attendance data:", error)
      } finally {
        setInitializing(false)
      }
    }

    void fetchInitialData()
  }, [profile])

  const captureCoordinates = useCallback((target: "checkin" | "checkout" | "switch", silent = false) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      const msg = "Geolocation is not supported by this browser. You can enter coordinates manually."
      if (target === "checkin") setGpsError(msg)
      else if (target === "switch") setSwitchGpsError(msg)
      else setCheckOutGpsError(msg)
      return
    }

    if (target === "checkin") {
      setCapturingGps(true)
      setGpsError(null)
    } else if (target === "switch") {
      setCapturingSwitchGps(true)
      setSwitchGpsError(null)
    } else {
      setCapturingCheckOutGps(true)
      setCheckOutGpsError(null)
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Math.round(position.coords.latitude * 1_000_000) / 1_000_000
        const lng = Math.round(position.coords.longitude * 1_000_000) / 1_000_000
        if (target === "checkin") {
          setLatitude(lat)
          setLongitude(lng)
          setCapturingGps(false)
        } else if (target === "switch") {
          setSwitchLatitude(lat)
          setSwitchLongitude(lng)
          setCapturingSwitchGps(false)
        } else {
          setCheckOutLatitude(lat)
          setCheckOutLongitude(lng)
          setManualOutLat(lat.toFixed(6))
          setManualOutLng(lng.toFixed(6))
          setCapturingCheckOutGps(false)
        }

        // Automatically look up readable Accra street/area name via free OpenStreetMap Nominatim
        void reverseGeocodeCoords(lat, lng).then((place) => {
          const areaLabel = place && !place.fallback ? place.label : null
          if (areaLabel) {
            if (target === "checkin") {
              setLocationInput((prev) => (!prev.trim() ? areaLabel : prev))
            } else if (target === "switch") {
              setSwitchLocationInput((prev) => (!prev.trim() ? areaLabel : prev))
            } else {
              setCheckOutLocationInput((prev) => (!prev.trim() ? areaLabel : prev))
            }
          }
          if (!silent) {
            toast({
              title: "GPS Coordinates Captured",
              description: areaLabel
                ? `Pinned ${areaLabel} (${lat.toFixed(5)}, ${lng.toFixed(5)}) via OpenStreetMap.`
                : `Pinned ${lat.toFixed(5)}, ${lng.toFixed(5)} for on-chain verification.`,
            })
          }
        })
      },
      (err) => {
        const msg =
          err.code === err.PERMISSION_DENIED
            ? "Location permission denied. Confirm your site name or enter coordinates manually."
            : "Could not acquire GPS fix automatically. Retry or confirm your site name below."
        if (target === "checkin") {
          setGpsError(msg)
          setCapturingGps(false)
        } else if (target === "switch") {
          setSwitchGpsError(msg)
          setCapturingSwitchGps(false)
        } else {
          setCheckOutGpsError(msg)
          setCapturingCheckOutGps(false)
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }, [])

  const handleSelectDutyMode = (mode: AttendanceDutyMode) => {
    setSelectedDutyMode(mode)
    setGpsError(null)
    if (mode === "office") {
      if (!locationInput.trim()) setLocationInput("Avenor Office")
    } else if (locationInput === "Avenor Office") {
      setLocationInput("")
    }
  }

  const getActiveWorkingStatus = useCallback((): ShiftStatus => {
    if (activeDutyMode === "field_work") return "field_work"
    if (activeDutyMode === "emergency_callout") return "emergency"
    return "in"
  }, [activeDutyMode])

  const handleBreakEnd = useCallback(async () => {
    if (!currentRecordId || !breakStartTime) return
    setBusy(true)
    try {
      const now = new Date()
      const breakDuration = Math.max(0, Math.floor((now.getTime() - breakStartTime.getTime()) / 1000))
      const newTotalBreakTime = totalBreakTime + breakDuration
      const restoredStatus = getActiveWorkingStatus()

      await recordAttendance({
        id: currentRecordId,
        status: restoredStatus,
        totalBreakTime: newTotalBreakTime,
        breakStartTime: null,
      })

      setStatus(restoredStatus)
      setTotalBreakTime(newTotalBreakTime)
      setBreakStartTime(null)
      breakAutoEndTriggeredRef.current = false
      onAttendanceChange?.()

      toast({ title: "Shift Resumed", description: "Your break has ended and your shift timer is running." })
    } catch (error) {
      toast({
        title: "Could Not Resume Shift",
        description: error instanceof Error ? error.message : "Failed to record break end.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }, [currentRecordId, breakStartTime, totalBreakTime, getActiveWorkingStatus, onAttendanceChange])

  // Pure display timer — never spams Firestore writes inside setInterval
  useEffect(() => {
    if (status === "out") return

    const tick = () => {
      const now = new Date()
      if (checkInTime) {
        const liveMetrics = calculateShiftMetrics({
          checkIn: checkInTime,
          end: now,
          loggedBreakSeconds:
            status === "break" && breakStartTime
              ? totalBreakTime + Math.max(0, Math.floor((now.getTime() - breakStartTime.getTime()) / 1000))
              : totalBreakTime,
          dutyMode: activeDutyMode,
          policy: schedulePolicy,
          manualOvertimeStart: overtimeStartTime,
          includeOvertime: true,
        })
        setElapsedTime(liveMetrics.grossSeconds)
        setLiveOvertimeSeconds(liveMetrics.overtimeSeconds)
      }
      if (status === "break" && breakStartTime) {
        const breakElapsed = Math.max(0, Math.floor((now.getTime() - breakStartTime.getTime()) / 1000))
        const remaining = DEFAULT_DESIGNATED_BREAK_SECONDS - breakElapsed - totalBreakTime
        setBreakTimeLeft(remaining)

        const graceSeconds = GRACE_MINUTES[employeeRole] * 60
        if (remaining < -graceSeconds && !breakAutoEndTriggeredRef.current) {
          breakAutoEndTriggeredRef.current = true
          void handleBreakEnd()
        }
      }
    }

    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [
    status,
    checkInTime,
    breakStartTime,
    totalBreakTime,
    overtimeStartTime,
    activeDutyMode,
    schedulePolicy,
    employeeRole,
    handleBreakEnd,
  ])

  const handleClockIn = async () => {
    if (!profile) return

    if (selectedDutyMode !== "office" && !locationInput.trim()) {
      toast({
        title: "Location Required",
        description: "Please enter the community, substation, or route area for this field dispatch.",
        variant: "destructive",
      })
      return
    }

    setBusy(true)
    try {
      const now = new Date()
      const initialStatus: ShiftStatus =
        selectedDutyMode === "field_work"
          ? "field_work"
          : selectedDutyMode === "emergency_callout"
            ? "emergency"
            : "in"

      const cleanLocation =
        locationInput.trim() || (selectedDutyMode === "office" ? "Avenor Office" : "Field Site")

      // Shifts remain Active during the workday; Field Clock-Out moves them into Pending Approval
      const response = await recordAttendance({
        userId: profile.uid,
        userName: profile.name,
        userEmail: profile.email,
        department: profile.department,
        date: now.toISOString().split("T")[0],
        checkIn: now.toISOString(),
        status: initialStatus,
        dutyMode: selectedDutyMode,
        location: cleanLocation,
        latitude,
        longitude,
        faultNote: selectedDutyMode !== "office" && faultNote.trim() ? faultNote.trim() : null,
        approvalStatus: "not_required",
      })

      setStatus(initialStatus)
      setActiveDutyMode(selectedDutyMode)
      setCheckInTime(now)
      setElapsedTime(0)
      setTotalBreakTime(0)
      setBreakStartTime(null)
      setOvertimeStartTime(null)
      setCurrentRecordId(response.record.id)
      setRecordHash(response.record.blockchainHash || null)
      setRecordTxHash(response.record.txHash || null)
      setApprovalStatus("not_required")
      setDutyTimeline(
        response.record.dutyTimeline && response.record.dutyTimeline.length > 0
          ? response.record.dutyTimeline
          : [
              {
                mode: selectedDutyMode,
                timestamp: now.toISOString(),
                location: cleanLocation,
                latitude,
                longitude,
                note: selectedDutyMode !== "office" && faultNote.trim() ? faultNote.trim() : null,
              },
            ],
      )
      setClockOutMethod(selectedDutyMode === "office" ? "office" : "field")
      setCheckOutLocationInput(cleanLocation)
      setCheckOutLatitude(null)
      setCheckOutLongitude(null)
      setManualOutLat("")
      setManualOutLng("")
      setShowManualCoords(false)
      setCheckOutNoteInput(faultNote.trim())
      setCompletedShift(null)

      const modeLabel = DUTY_META[selectedDutyMode].label

      await createAuditLog({
        eventType: "Attendance Clock-In",
        description: response.record.txHash
          ? `${profile.name} clocked in (${modeLabel}) at ${cleanLocation} (${formatTimeShort(now)}, Sepolia tx ${response.record.txHash.slice(0, 12)}...)`
          : `${profile.name} clocked in (${modeLabel}) at ${cleanLocation} (${formatTimeShort(now)})`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      onAttendanceChange?.()

      toast({
        title: response.record.txHash ? `${modeLabel} Anchored On-Chain` : `${modeLabel} Active`,
        description:
          selectedDutyMode !== "office"
            ? `Shift active since ${formatTimeShort(now)}. Complete Field Clock-Out at end of duty to submit GPS and hours for supervisor review.`
            : response.record.txHash
              ? `Clocked in at ${formatTimeShort(now)} and anchored on Ethereum Sepolia.`
              : `Clocked in at ${formatTimeShort(now)}.`,
      })
    } catch (error) {
      toast({
        title: "Clock-In Failed",
        description: error instanceof Error ? error.message : "Could not record clock-in.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }

  const handleBreakStart = async () => {
    if (!currentRecordId) return
    setBusy(true)
    try {
      const now = new Date()
      await recordAttendance({
        id: currentRecordId,
        status: "break",
        breakStartTime: now.toISOString(),
      })

      setStatus("break")
      setBreakStartTime(now)
      breakAutoEndTriggeredRef.current = false
      onAttendanceChange?.()

      toast({
        title: "Break Started",
        description: `Break started at ${formatTimeShort(now)}.`,
      })
    } catch (error) {
      toast({
        title: "Failed to Start Break",
        description: error instanceof Error ? error.message : "Could not start break.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }

  const handleStartOvertime = async () => {
    if (!currentRecordId || !checkInTime) return
    setBusy(true)
    try {
      const now = new Date()
      // Anchor overtime start immediately after official office closing time (e.g., 5:00 PM)
      const boundaries = getScheduleBoundaries(checkInTime, schedulePolicy)
      const anchoredOvertimeStart =
        activeDutyMode === "emergency_callout" ? now : boundaries.workEnd

      await recordAttendance({
        id: currentRecordId,
        status: "overtime",
        overtimeStartTime: anchoredOvertimeStart.toISOString(),
      })

      setStatus("overtime")
      setOvertimeStartTime(anchoredOvertimeStart)
      setConfirmPostCloseOvertime(true)
      onAttendanceChange?.()
      toast({
        title: "Overtime Active",
        description:
          activeDutyMode === "emergency_callout"
            ? `Emergency overtime tracking started at ${formatTimeShort(anchoredOvertimeStart)}.`
            : `Overtime anchored immediately after office close (${formatScheduleTime(schedulePolicy.workEndTime)}).`,
      })
    } catch (error) {
      toast({
        title: "Failed to Start Overtime",
        description: error instanceof Error ? error.message : "Could not switch shift to overtime.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }

  const openSwitchDutyModal = (presetMode?: AttendanceDutyMode) => {
    const defaultTarget: AttendanceDutyMode =
      presetMode && presetMode !== activeDutyMode
        ? presetMode
        : activeDutyMode === "office"
          ? "field_work"
          : "office"
    setSwitchTargetMode(defaultTarget)
    setSwitchLocationInput(defaultTarget === "office" ? "Avenor Office" : "")
    setSwitchLatitude(null)
    setSwitchLongitude(null)
    setSwitchNoteInput("")
    setSwitchGpsError(null)
    setSwitchDutyDialogOpen(true)

    if (defaultTarget !== "office") {
      captureCoordinates("switch", true)
    }
  }

  const handleSelectSwitchTarget = (nextMode: AttendanceDutyMode) => {
    if (nextMode === activeDutyMode) return
    setSwitchTargetMode(nextMode)
    setSwitchGpsError(null)
    if (nextMode === "office") {
      setSwitchLocationInput("Avenor Office")
    } else {
      if (switchLocationInput === "Avenor Office") {
        setSwitchLocationInput("")
      }
      if (switchLatitude === null && switchLongitude === null) {
        captureCoordinates("switch", true)
      }
    }
  }

  const handleConfirmSwitchDuty = async () => {
    if (!currentRecordId || !profile) return
    if (switchTargetMode === activeDutyMode) {
      toast({
        title: "Already on This Duty",
        description: `Your shift is already logged under ${DUTY_META[activeDutyMode].label}.`,
        variant: "destructive",
      })
      return
    }
    if (switchTargetMode !== "office" && !switchLocationInput.trim()) {
      toast({
        title: "Destination Required",
        description: "Enter the community, substation, or site for this mid-shift dispatch.",
        variant: "destructive",
      })
      return
    }
    if (dutyTimeline.length >= 20) {
      toast({
        title: "Transition Limit Reached",
        description: "Maximum of 20 duty transitions can be logged in a single shift.",
        variant: "destructive",
      })
      return
    }

    setBusy(true)
    try {
      const now = new Date()
      const cleanLoc =
        switchLocationInput.trim() || (switchTargetMode === "office" ? "Avenor Office" : "Field Site")
      const cleanNote = switchNoteInput.trim() || null

      const baseTimeline: DutyTimelineEvent[] =
        dutyTimeline.length > 0
          ? dutyTimeline
          : [
              {
                mode: activeDutyMode,
                timestamp: (checkInTime || now).toISOString(),
                location: locationInput.trim() || (activeDutyMode === "office" ? "Avenor Office" : "Field Site"),
                latitude,
                longitude,
                note: faultNote.trim() || null,
              },
            ]

      const newEvent: DutyTimelineEvent = {
        mode: switchTargetMode,
        timestamp: now.toISOString(),
        location: cleanLoc,
        latitude: switchLatitude,
        longitude: switchLongitude,
        note: cleanNote,
      }
      const nextTimeline = [...baseTimeline, newEvent]

      const nextStatus: ShiftStatus =
        status === "overtime"
          ? "overtime"
          : switchTargetMode === "field_work"
            ? "field_work"
            : switchTargetMode === "emergency_callout"
              ? "emergency"
              : "in"

      const mergedNote = cleanNote
        ? faultNote.trim()
          ? `${faultNote.trim()} | ${DUTY_META[switchTargetMode].label}: ${cleanNote}`.slice(0, 300)
          : cleanNote
        : faultNote.trim() || null

      const response = await recordAttendance({
        id: currentRecordId,
        status: nextStatus,
        dutyMode: switchTargetMode,
        dutyTimeline: nextTimeline,
        faultNote: mergedNote,
      })

      setActiveDutyMode(switchTargetMode)
      setStatus(nextStatus)
      setDutyTimeline(
        response.record.dutyTimeline && response.record.dutyTimeline.length > 0
          ? response.record.dutyTimeline
          : nextTimeline,
      )
      if (mergedNote) setFaultNote(mergedNote)
      setClockOutMethod(switchTargetMode === "office" ? "office" : "field")
      setCheckOutLocationInput(cleanLoc)
      setSwitchDutyDialogOpen(false)

      const fromLabel = DUTY_META[activeDutyMode].label
      const toLabel = DUTY_META[switchTargetMode].label
      const coordTag =
        switchLatitude !== null && switchLongitude !== null
          ? ` [${switchLatitude.toFixed(5)}, ${switchLongitude.toFixed(5)}]`
          : ""

      await createAuditLog({
        eventType: "Mid-Shift Duty Switch",
        description: `${profile.name} switched from ${fromLabel} to ${toLabel} at ${cleanLoc}${coordTag} (${formatTimeShort(now)})`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      onAttendanceChange?.()

      toast({
        title: switchTargetMode === "office" ? "Returned to Office Duty" : `Switched to ${toLabel}`,
        description: `Logged at ${formatTimeShort(now)} (${cleanLoc}) inside today's active shift.`,
      })
    } catch (error) {
      toast({
        title: "Duty Switch Failed",
        description: error instanceof Error ? error.message : "Could not record mid-shift duty switch.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }

  const openClockOutModal = () => {
    const defaultMethod = activeDutyMode === "office" ? "office" : "field"
    const latestSeg = dutyTimeline.length > 0 ? dutyTimeline[dutyTimeline.length - 1] : null
    setClockOutMethod(defaultMethod)
    setCheckOutLocationInput(
      defaultMethod === "office" ? "Avenor Office" : latestSeg?.location || locationInput.trim() || "",
    )
    setCheckOutNoteInput(faultNote)
    setCheckOutGpsError(null)
    setShowManualCoords(false)

    // Default OT confirmation ON if they started OT or stayed past closing + grace period, OFF if within grace window
    if (checkInTime) {
      const preview = calculateShiftMetrics({
        checkIn: checkInTime,
        end: new Date(Math.max(Date.now(), checkInTime.getTime())),
        loggedBreakSeconds: totalBreakTime,
        dutyMode: activeDutyMode,
        policy: schedulePolicy,
        manualOvertimeStart: overtimeStartTime,
      })
      setConfirmPostCloseOvertime(Boolean(overtimeStartTime) || (preview.isPastOfficeClose && !preview.withinCloseGraceWindow))
    } else {
      setConfirmPostCloseOvertime(false)
    }

    setClockOutDialogOpen(true)

    // Automatically attempt a fresh GPS lock when opening Field Clock-Out
    if (defaultMethod === "field" && checkOutLatitude === null && checkOutLongitude === null) {
      captureCoordinates("checkout", true)
    }
  }

  const handleSwitchClockOutMethod = (nextMethod: "office" | "field") => {
    setClockOutMethod(nextMethod)
    setCheckOutGpsError(null)
    if (nextMethod === "office") {
      setCheckOutLocationInput("Avenor Office")
    } else {
      if (checkOutLocationInput === "Avenor Office") {
        setCheckOutLocationInput(locationInput !== "Avenor Office" ? locationInput : "")
      }
      if (checkOutLatitude === null && checkOutLongitude === null) {
        captureCoordinates("checkout", true)
      }
    }
  }

  const handleUseCheckInCoords = () => {
    if (latitude === null || longitude === null) return
    setCheckOutLatitude(latitude)
    setCheckOutLongitude(longitude)
    setManualOutLat(latitude.toFixed(6))
    setManualOutLng(longitude.toFixed(6))
    setCheckOutGpsError(null)
    toast({
      title: "Check-In GPS Applied",
      description: `Using ${latitude.toFixed(5)}, ${longitude.toFixed(5)} for Field Clock-Out.`,
    })
  }

  const handleClockOut = async () => {
    if (!currentRecordId || !profile) return

    if (clockOutMethod === "field" && !checkOutLocationInput.trim()) {
      toast({
        title: "Field Location Required",
        description: "Enter the community, substation, or site where you are clocking out.",
        variant: "destructive",
      })
      return
    }

    // Resolve final GPS coordinates cleanly (manual inputs override if open & filled)
    let resolvedLat = checkOutLatitude
    let resolvedLng = checkOutLongitude
    if (showManualCoords && (manualOutLat.trim() || manualOutLng.trim())) {
      const parsedLat = parseManualCoord(manualOutLat, -90, 90)
      const parsedLng = parseManualCoord(manualOutLng, -180, 180)
      if (parsedLat === null || parsedLng === null) {
        setCheckOutGpsError("Enter valid coordinates: Latitude (-90 to 90) and Longitude (-180 to 180).")
        return
      }
      resolvedLat = parsedLat
      resolvedLng = parsedLng
    }

    setBusy(true)
    try {
      const nowMs = checkInTime ? Math.max(Date.now(), checkInTime.getTime()) : Date.now()
      const now = new Date(nowMs)
      const loggedBreakSeconds =
        status === "break" && breakStartTime
          ? totalBreakTime + Math.max(0, Math.floor((nowMs - breakStartTime.getTime()) / 1000))
          : totalBreakTime

      const breakdown = checkInTime
        ? calculateShiftMetrics({
            checkIn: checkInTime,
            end: now,
            loggedBreakSeconds,
            dutyMode: activeDutyMode,
            policy: schedulePolicy,
            manualOvertimeStart: overtimeStartTime,
            includeOvertime: confirmPostCloseOvertime,
          })
        : null

      const finalBreakSeconds = breakdown ? breakdown.effectiveBreakSeconds : loggedBreakSeconds
      const overtimeDuration = breakdown ? breakdown.overtimeSeconds : 0
      const finalOvertimeStartIso =
        breakdown?.effectiveOvertimeStart && overtimeDuration > 0
          ? breakdown.effectiveOvertimeStart.toISOString()
          : null

      const finalLocation =
        checkOutLocationInput.trim() ||
        (clockOutMethod === "field" ? locationInput.trim() || "Field Site" : "Avenor Office")

      const hadFieldSegment =
        activeDutyMode !== "office" ||
        dutyTimeline.some((evt) => evt.mode === "field_work" || evt.mode === "emergency_callout")

      // Move shift into Pending Approval upon Field Clock-Out or any shift that included mid-shift field/emergency work
      const shouldRequestApproval = clockOutMethod === "field" || hadFieldSegment

      const nextApprovalStatus: AttendanceApprovalStatus | undefined = shouldRequestApproval
        ? "pending"
        : undefined

      const response = await recordAttendance({
        id: currentRecordId,
        checkOut: now.toISOString(),
        totalBreakTime: finalBreakSeconds,
        breakStartTime: null,
        overtime: overtimeDuration,
        overtimeStartTime: finalOvertimeStartIso,
        status: "out",
        dutyMode: activeDutyMode,
        dutyTimeline: dutyTimeline.length > 0 ? dutyTimeline : undefined,
        clockOutMethod,
        checkOutLocation: finalLocation,
        checkOutLatitude: resolvedLat,
        checkOutLongitude: resolvedLng,
        faultNote: checkOutNoteInput.trim() ? checkOutNoteInput.trim() : faultNote.trim() || null,
        approvalStatus: nextApprovalStatus,
      })

      setStatus("out")
      setBreakStartTime(null)
      setOvertimeStartTime(null)
      setCurrentRecordId(null)
      setCheckOutLatitude(resolvedLat)
      setCheckOutLongitude(resolvedLng)
      setClockOutDialogOpen(false)
      setCompletedShift(response.record)
      if (nextApprovalStatus) setApprovalStatus(nextApprovalStatus)

      const methodLabel = clockOutMethod === "field" ? "Field Clock-Out" : "Office Clock-Out"
      const coordTag =
        resolvedLat !== null && resolvedLng !== null
          ? ` [${resolvedLat.toFixed(5)}, ${resolvedLng.toFixed(5)}]`
          : ""

      await createAuditLog({
        eventType: "Attendance Clock-Out",
        description: response.record.checkOutTxHash
          ? `${profile.name} completed ${methodLabel} at ${finalLocation}${coordTag} (${formatTimeShort(now)}, Sepolia tx ${response.record.checkOutTxHash.slice(0, 12)}...)`
          : `${profile.name} completed ${methodLabel} at ${finalLocation}${coordTag} (${formatTimeShort(now)})`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      onAttendanceChange?.()

      toast({
        title: response.record.checkOutTxHash
          ? `${methodLabel} Anchored On-Chain`
          : `${methodLabel} Recorded`,
        description:
          response.record.approvalStatus === "pending"
            ? `Clocked out from ${finalLocation} at ${formatTimeShort(now)}. Full shift and field GPS submitted for supervisor review.`
            : response.record.checkOutTxHash
              ? `Clocked out from ${finalLocation} at ${formatTimeShort(now)} and anchored on Ethereum Sepolia.`
              : `Clocked out from ${finalLocation} at ${formatTimeShort(now)}.`,
      })
    } catch (error) {
      toast({
        title: "Clock-Out Failed",
        description: error instanceof Error ? error.message : "Could not complete clock-out.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }

  const handleStartAnotherShift = () => {
    setCompletedShift(null)
    setCheckInTime(null)
    setElapsedTime(0)
    setTotalBreakTime(0)
    setRecordHash(null)
    setRecordTxHash(null)
    setApprovalStatus("not_required")
    setLatitude(null)
    setLongitude(null)
    setCheckOutLatitude(null)
    setCheckOutLongitude(null)
    setManualOutLat("")
    setManualOutLng("")
    setShowManualCoords(false)
    setFaultNote("")
    setDutyTimeline([])
    setLocationInput(selectedDutyMode === "office" ? "Avenor Office" : "")
  }

  const activeModeInfo = DUTY_META[activeDutyMode]
  const ActiveModeIcon = activeModeInfo.icon
  const latestTimelineEvent = dutyTimeline.length > 0 ? dutyTimeline[dutyTimeline.length - 1] : null
  const activeSiteDisplay = latestTimelineEvent?.location || locationInput || "Active Site"
  const activeLatDisplay = latestTimelineEvent?.latitude ?? latitude
  const activeLngDisplay = latestTimelineEvent?.longitude ?? longitude
  const hasMidShiftFieldSegment =
    activeDutyMode !== "office" ||
    dutyTimeline.some((evt) => evt.mode === "field_work" || evt.mode === "emergency_callout")
  const isPastOfficeClose =
    status !== "out" &&
    status !== "overtime" &&
    activeDutyMode !== "emergency_callout" &&
    liveOvertimeSeconds > 0

  const activeLoggedBreakNow =
    status === "break" && breakStartTime
      ? totalBreakTime + Math.max(0, Math.floor((Date.now() - breakStartTime.getTime()) / 1000))
      : totalBreakTime

  const liveMetricsNow = checkInTime
    ? calculateShiftMetrics({
        checkIn: checkInTime,
        end: new Date(Math.max(Date.now(), checkInTime.getTime())),
        loggedBreakSeconds: activeLoggedBreakNow,
        dutyMode: activeDutyMode,
        policy: schedulePolicy,
        manualOvertimeStart: overtimeStartTime,
        includeOvertime: true,
      })
    : null

  const clockOutPreview = checkInTime
    ? calculateShiftMetrics({
        checkIn: checkInTime,
        end: new Date(Math.max(Date.now(), checkInTime.getTime())),
        loggedBreakSeconds: activeLoggedBreakNow,
        dutyMode: activeDutyMode,
        policy: schedulePolicy,
        manualOvertimeStart: overtimeStartTime,
        includeOvertime: confirmPostCloseOvertime,
      })
    : null

  const breakWindowLabel = `${formatScheduleTime(schedulePolicy.breakStartTime || "12:00")} – ${formatScheduleTime(schedulePolicy.breakEndTime || "13:00")}`

  return (
    <>
      <Card className="border-slate-200 shadow-none">
        <CardHeader className="pb-4 border-b border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-lg text-navy">Shift &amp; Field Dispatch</CardTitle>
              <CardDescription className="text-xs mt-0.5">
                {currentDateLabel} · ECG Standard Hours: {formatScheduleTime(schedulePolicy.workStartTime)} –{" "}
                {formatScheduleTime(schedulePolicy.workEndTime)}
              </CardDescription>
            </div>

            {!initializing && status !== "out" && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium">
                <span className={cn("inline-flex items-center gap-1.5", activeModeInfo.accentText)}>
                  <ActiveModeIcon className="h-3.5 w-3.5" />
                  {activeModeInfo.label} (Active)
                </span>
                {status === "break" && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-amber-700">On Break</span>
                  </>
                )}
                {status === "overtime" && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-purple-700">Overtime Active</span>
                  </>
                )}
              </div>
            )}
          </div>
        </CardHeader>

        <CardContent className="pt-5 space-y-5">
          {initializing ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading shift status...
            </div>
          ) : status !== "out" ? (
            /* ==================== STATE 2: ACTIVE SHIFT ==================== */
            <div className="space-y-5">
              {/* Primary Timer & Shift Readout */}
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-slate-100">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    {liveMetricsNow?.autoBreakApplied ? "Net Working Time (1h break deducted)" : "Elapsed Shift Duration"}
                  </p>
                  <p className="text-4xl font-bold font-mono tabular-nums tracking-tight text-navy mt-1">
                    {formatClockDuration(liveMetricsNow ? liveMetricsNow.netWorkedSeconds : elapsedTime)}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 mt-2">
                    <span className="tabular-nums">Clocked in {formatTimeShort(checkInTime)}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-steel-blue" />
                      {activeSiteDisplay}
                    </span>
                    {activeLatDisplay !== null && activeLngDisplay !== null && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">
                          {activeLatDisplay.toFixed(5)}, {activeLngDisplay.toFixed(5)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-6 sm:text-right">
                  <div>
                    <p className="text-xs text-muted-foreground">Break Deducted</p>
                    <p className="text-base font-semibold font-mono tabular-nums text-navy">
                      {formatClockDuration(liveMetricsNow ? liveMetricsNow.effectiveBreakSeconds : totalBreakTime)}
                    </p>
                    {activeDutyMode !== "emergency_callout" && (
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {liveMetricsNow?.autoBreakApplied
                          ? `Auto-deducted (${breakWindowLabel})`
                          : `Break window: ${breakWindowLabel}`}
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Overtime {activeDutyMode !== "emergency_callout" ? `(after ${formatScheduleTime(schedulePolicy.workEndTime)})` : ""}
                    </p>
                    <p
                      className={cn(
                        "text-base font-semibold font-mono tabular-nums",
                        liveOvertimeSeconds > 0 ? "text-purple-700" : "text-navy",
                      )}
                    >
                      {liveOvertimeSeconds > 0 ? formatClockDuration(liveOvertimeSeconds) : "00:00:00"}
                    </p>
                  </div>
                </div>
              </div>

              {activeDutyMode !== "office" && (
                <p className="text-xs text-slate-600">
                  Shift is active in the field. You can <strong>Return to Office</strong> if heading back to Avenor HQ,
                  or complete <strong>Field Clock-Out</strong> directly on-site to submit GPS and hours for supervisor
                  review.
                </p>
              )}

              {activeDutyMode === "office" && dutyTimeline.length > 1 && hasMidShiftFieldSegment && (
                <p className="text-xs text-slate-600">
                  Back at Avenor Office after field dispatch. Your mid-shift field segment will be included for
                  supervisor verification when you clock out.
                </p>
              )}

              {/* Chronological Mid-Shift Duty Timeline */}
              {dutyTimeline.length > 1 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Shift Duty Timeline
                    </span>
                    <span className="text-[11px] font-medium text-steel-blue">
                      {dutyTimeline.length - 1} mid-shift switch{dutyTimeline.length - 1 === 1 ? "" : "es"}
                    </span>
                  </div>
                  <ol className="space-y-2">
                    {dutyTimeline.map((evt, idx) => {
                      const meta = DUTY_META[evt.mode]
                      const EvtIcon = meta.icon
                      const isCurrent = idx === dutyTimeline.length - 1
                      return (
                        <li key={`${evt.timestamp}-${idx}`} className="flex items-start gap-2.5 text-xs">
                          <span
                            className={cn(
                              "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                              isCurrent
                                ? "border-steel-blue bg-blue-50 text-steel-blue"
                                : "border-slate-300 bg-white text-slate-500",
                            )}
                          >
                            <EvtIcon className="h-3 w-3" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className={cn("font-semibold", isCurrent ? "text-navy" : "text-slate-700")}>
                                {meta.label}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                                {formatTimeShort(new Date(evt.timestamp))}
                              </span>
                              {evt.location && (
                                <>
                                  <span className="text-slate-300" aria-hidden="true">·</span>
                                  <span className="text-slate-600 truncate max-w-[200px]">{evt.location}</span>
                                </>
                              )}
                              {typeof evt.latitude === "number" && typeof evt.longitude === "number" && (
                                <span className="font-mono text-[10px] text-emerald-700">
                                  ({evt.latitude.toFixed(4)}, {evt.longitude.toFixed(4)})
                                </span>
                              )}
                            </div>
                            {evt.note && <p className="text-[11px] text-muted-foreground mt-0.5">{evt.note}</p>}
                          </div>
                        </li>
                      )
                    })}
                  </ol>
                </div>
              )}

              {faultNote && dutyTimeline.length <= 1 && (
                <p className="text-xs text-slate-600">
                  <span className="font-medium text-slate-800">Assignment Note:</span> {faultNote}
                </p>
              )}

              {/* Contextual Break / Overtime Banners */}
              {status === "break" && (
                <div
                  className={cn(
                    "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border px-4 py-3 text-xs",
                    breakTimeLeft < 0
                      ? "border-red-200 bg-red-50 text-red-900"
                      : breakTimeLeft < 300
                        ? "border-amber-200 bg-amber-50 text-amber-900"
                        : "border-blue-200 bg-blue-50 text-navy",
                  )}
                >
                  <div>
                    <p className="font-semibold">Shift Paused — On Break</p>
                    <p className="font-mono tabular-nums mt-0.5">
                      {breakTimeLeft > 0
                        ? `Remaining break allowance: ${formatClockDuration(breakTimeLeft)}`
                        : `Break allowance exceeded by ${formatClockDuration(Math.abs(breakTimeLeft))}`}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => void handleBreakEnd()}
                    disabled={busy}
                    className="bg-steel-blue hover:bg-steel-blue/90 text-white whitespace-nowrap shrink-0"
                  >
                    <Play className="mr-1.5 h-3.5 w-3.5" />
                    Resume Shift
                  </Button>
                </div>
              )}

              {isPastOfficeClose && (
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-lg border border-purple-200 bg-purple-50/70 px-4 py-2.5 text-xs text-purple-950">
                  <span>
                    Past office closing time ({formatScheduleTime(schedulePolicy.workEndTime)}). Overtime is counting
                    automatically from {formatScheduleTime(schedulePolicy.workEndTime)} (
                    <span className="font-mono tabular-nums font-semibold">{formatClockDuration(liveOvertimeSeconds)}</span>).
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleStartOvertime()}
                    disabled={busy}
                    className="border-purple-300 bg-white text-purple-800 hover:bg-purple-50 whitespace-nowrap shrink-0"
                  >
                    <Timer className="mr-1.5 h-3.5 w-3.5" />
                    Mark Overtime Active
                  </Button>
                </div>
              )}

              {/* On-chain proof line */}
              {(recordTxHash || recordHash) && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800 bg-emerald-50/70 border border-emerald-200/80 rounded-lg px-3.5 py-2">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                    {recordTxHash ? "Clock-In Anchored on Ethereum Sepolia" : "Clock-In SHA-256 Verified"}
                  </span>
                  {recordTxHash ? (
                    <a
                      href={`https://sepolia.etherscan.io/tx/${recordTxHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-steel-blue hover:underline whitespace-nowrap shrink-0"
                    >
                      {recordTxHash.slice(0, 10)}...{recordTxHash.slice(-6)}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="font-mono text-[11px] text-emerald-700 truncate max-w-[200px]">
                      {recordHash}
                    </span>
                  )}
                </div>
              )}

              {/* Active Shift Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {status === "break" ? (
                    <Button
                      variant="outline"
                      onClick={() => void handleBreakEnd()}
                      disabled={busy}
                      className="border-steel-blue text-steel-blue hover:bg-steel-blue/10 whitespace-nowrap"
                    >
                      <Play className="mr-2 h-4 w-4" />
                      Resume Shift
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      onClick={() => void handleBreakStart()}
                      disabled={busy || totalBreakTime >= 3600}
                      className="border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Coffee className="mr-2 h-4 w-4" />
                      Take Break
                    </Button>
                  )}

                  {!officeOnly && status !== "break" && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => openSwitchDutyModal(activeDutyMode === "office" ? "field_work" : "office")}
                      disabled={busy}
                      className="border-steel-blue/50 text-steel-blue hover:bg-blue-50 whitespace-nowrap"
                    >
                      <ArrowRightLeft className="mr-2 h-4 w-4" />
                      {activeDutyMode === "office" ? "Dispatch to Field / Call-Out" : "Return to Office / Switch"}
                    </Button>
                  )}

                  {status !== "overtime" && status !== "break" && (
                    <Button
                      variant="outline"
                      onClick={() => void handleStartOvertime()}
                      disabled={busy}
                      className="border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Timer className="mr-2 h-4 w-4" />
                      Start Overtime
                    </Button>
                  )}
                </div>

                <Button
                  variant="destructive"
                  onClick={openClockOutModal}
                  disabled={busy}
                  className="px-5 whitespace-nowrap"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  {activeDutyMode === "office" ? "Clock Out" : "Complete Field Clock-Out"}
                </Button>
              </div>
            </div>
          ) : completedShift ? (
            /* ==================== STATE 3: SHIFT COMPLETED RECEIPT ==================== */
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-100">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-navy">
                      {completedShift.clockOutMethod === "field"
                        ? "Shift Completed — Field Clock-Out Recorded"
                        : "Shift Completed — Office Clock-Out Recorded"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {DUTY_META[completedShift.dutyMode || "office"].label} · {completedShift.date}
                      {completedShift.approvalStatus === "pending" && " · Pending Supervisor Review"}
                      {completedShift.approvalStatus === "approved" && " · Supervisor Approved"}
                      {completedShift.approvalStatus === "rejected" && " · Rejected"}
                    </p>
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleStartAnotherShift}
                  className="whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                  Start New Shift / Call-Out
                </Button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Clock In</p>
                  <p className="font-semibold font-mono tabular-nums text-navy mt-0.5">
                    {formatTimeShort(new Date(completedShift.checkIn))}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Clock Out</p>
                  <p className="font-semibold font-mono tabular-nums text-navy mt-0.5">
                    {completedShift.checkOut ? formatTimeShort(new Date(completedShift.checkOut)) : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Break Deducted</p>
                  <p className="font-semibold font-mono tabular-nums text-navy mt-0.5">
                    {formatReadableDuration(completedShift.totalBreakTime || 0)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Net Worked</p>
                  <p className="font-semibold font-mono tabular-nums text-navy mt-0.5">
                    {completedShift.checkOut
                      ? formatReadableDuration(
                          Math.max(
                            0,
                            Math.floor(
                              (new Date(completedShift.checkOut).getTime() -
                                new Date(completedShift.checkIn).getTime()) /
                                1000,
                            ) - (completedShift.totalBreakTime || 0),
                          ),
                        )
                      : "—"}
                  </p>
                  {completedShift.overtime > 0 && (
                    <p className="text-[11px] font-mono tabular-nums text-purple-700">
                      +{formatReadableDuration(completedShift.overtime)} OT (from{" "}
                      {completedShift.overtimeStartTime
                        ? formatTimeShort(new Date(completedShift.overtimeStartTime))
                        : formatScheduleTime(schedulePolicy.workEndTime)}
                      )
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Clock-Out Site &amp; GPS</p>
                  <p className="font-medium text-navy mt-0.5 truncate">
                    {completedShift.checkOutLocation || completedShift.location || "Avenor Office"}
                  </p>
                  {typeof completedShift.checkOutLatitude === "number" &&
                    typeof completedShift.checkOutLongitude === "number" && (
                      <p className="font-mono tabular-nums text-[11px] text-slate-500">
                        {completedShift.checkOutLatitude.toFixed(5)}, {completedShift.checkOutLongitude.toFixed(5)}
                      </p>
                    )}
                </div>
              </div>

              {completedShift.dutyTimeline && completedShift.dutyTimeline.length > 1 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Recorded Mid-Shift Duty Transitions ({completedShift.dutyTimeline.length - 1})
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-700">
                    {completedShift.dutyTimeline.map((evt, idx) => (
                      <span key={`${evt.timestamp}-${idx}`} className="inline-flex items-center gap-1">
                        {idx > 0 && <span className="text-slate-400">→</span>}
                        <span className="font-medium text-navy">{DUTY_META[evt.mode].label}</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          ({formatTimeShort(new Date(evt.timestamp))})
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {completedShift.approvalStatus === "pending" && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950">
                  <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Status: <strong>Pending Approval</strong> — Your completed shift timeframe, duty transitions, and
                    field GPS have been sent to your supervisor for one-step verification.
                  </span>
                </div>
              )}

              {(completedShift.txHash || completedShift.checkOutTxHash) && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-emerald-800 bg-emerald-50/60 border border-emerald-200/80 rounded-lg px-3.5 py-2">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                    On-Chain Audit Trail
                  </span>
                  {completedShift.txHash && (
                    <a
                      href={`https://sepolia.etherscan.io/tx/${completedShift.txHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-steel-blue hover:underline"
                    >
                      Clock-In Tx <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {completedShift.checkOutTxHash && (
                    <a
                      href={`https://sepolia.etherscan.io/tx/${completedShift.checkOutTxHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-sky-700 hover:underline"
                    >
                      Clock-Out Tx <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* ==================== STATE 1: READY TO CLOCK IN ==================== */
            <div className="space-y-4">
              {!officeOnly && (
                <div className="space-y-2">
                  <Label className="text-xs font-medium text-slate-600">Duty Assignment</Label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(["office", "field_work", "emergency_callout"] as AttendanceDutyMode[]).map((mode) => {
                      const meta = DUTY_META[mode]
                      const Icon = meta.icon
                      const isSelected = selectedDutyMode === mode
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => handleSelectDutyMode(mode)}
                          className={cn(
                            "flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel-blue",
                            isSelected
                              ? meta.activeSurface
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                          )}
                        >
                          <Icon className={cn("h-4 w-4 shrink-0 mt-0.5", meta.accentText)} />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">{meta.label}</div>
                            <div className="text-[11px] text-muted-foreground mt-0.5">{meta.shortDesc}</div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {selectedDutyMode === "field_work" && (
                <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-950">
                  <AlertCircle className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
                  <span>
                    Field Work shifts stay <strong>Active</strong> during the day without waiting for upfront approval.
                    At end of duty, complete <strong>Field Clock-Out</strong> with GPS to submit your shift for
                    supervisor review.
                  </span>
                </div>
              )}

              {selectedDutyMode === "emergency_callout" && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950">
                  <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Emergency call-outs stay <strong>Active</strong> while restoring power and move into{" "}
                    <strong>Pending Approval</strong> once you complete Field Clock-Out with your site GPS.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="checkInLocation" className="text-xs font-medium text-slate-700">
                    {selectedDutyMode === "office" ? "Office Location" : "Community / Field Route Area"}
                  </Label>
                  <Input
                    id="checkInLocation"
                    value={locationInput}
                    onChange={(e) => setLocationInput(e.target.value)}
                    placeholder={
                      selectedDutyMode === "office"
                        ? "Avenor Office"
                        : "e.g., Kaneshie, Dansoman, Ablekuma, Sowutuom"
                    }
                    className="h-9 bg-white text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-700">
                    {selectedDutyMode === "office" ? "GPS Pin (Optional)" : "Start-of-Shift GPS (Recommended)"}
                  </Label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => captureCoordinates("checkin")}
                      disabled={capturingGps}
                      className="h-9 flex-1 bg-white border-slate-300 text-slate-700 hover:bg-slate-50 font-normal"
                    >
                      {capturingGps ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Navigation className="mr-1.5 h-3.5 w-3.5 text-steel-blue" />
                      )}
                      {latitude !== null && longitude !== null ? (
                        <span className="font-mono tabular-nums text-xs">
                          {latitude.toFixed(5)}, {longitude.toFixed(5)}
                        </span>
                      ) : (
                        "Capture Current GPS"
                      )}
                    </Button>
                    {latitude !== null && longitude !== null && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-9 px-2 text-xs text-muted-foreground"
                        onClick={() => {
                          setLatitude(null)
                          setLongitude(null)
                        }}
                      >
                        Clear
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {gpsError && <p className="text-xs text-amber-700">{gpsError}</p>}

              {latitude !== null && longitude !== null && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-emerald-700 inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      {checkInOsmPlace && !checkInOsmPlace.fallback
                        ? `OpenStreetMap Location: ${checkInOsmPlace.label}`
                        : `Live GPS Pin: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`}
                    </span>
                    {checkInOsmPlace && !checkInOsmPlace.fallback && locationInput !== checkInOsmPlace.label && (
                      <button
                        type="button"
                        onClick={() => setLocationInput(checkInOsmPlace.label)}
                        className="text-[11px] font-medium text-steel-blue hover:underline"
                      >
                        Use as site name
                      </button>
                    )}
                  </div>
                  <OsmMapView
                    pins={[
                      {
                        id: "checkin-preview",
                        lat: latitude,
                        lng: longitude,
                        title: locationInput.trim() || "Check-In Location",
                        subtitle:
                          checkInOsmPlace && !checkInOsmPlace.fallback
                            ? checkInOsmPlace.label
                            : "Live GPS Check-In Pin",
                        badgeText: "Your Pin",
                        variant: selectedDutyMode === "emergency_callout" ? "emergency" : "start",
                      },
                    ]}
                    showHqGeofence={true}
                    height={175}
                    showLegend={true}
                  />
                </div>
              )}

              {selectedDutyMode !== "office" && (
                <div className="space-y-1.5">
                  <Label htmlFor="faultNote" className="text-xs font-medium text-slate-700">
                    {selectedDutyMode === "emergency_callout"
                      ? "Outage / Fault Reference Note"
                      : "Field Assignment / Meter Route Note"}
                  </Label>
                  <Input
                    id="faultNote"
                    value={faultNote}
                    onChange={(e) => setFaultNote(e.target.value)}
                    placeholder={
                      selectedDutyMode === "emergency_callout"
                        ? "e.g., Feeder 4 outage restoration near Odorkor Market"
                        : "e.g., Postpaid meter reading audit — Ablekuma North"
                    }
                    className="h-9 bg-white text-sm"
                  />
                </div>
              )}

              <div className="pt-1">
                <Button
                  className="w-full h-10 bg-steel-blue hover:bg-steel-blue/90 text-white font-medium"
                  onClick={() => void handleClockIn()}
                  disabled={busy || !profile}
                >
                  {busy ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Recording &amp; Anchoring...
                    </>
                  ) : (
                    <>
                      <Clock className="mr-2 h-4 w-4" />
                      {selectedDutyMode === "field_work"
                        ? "Clock In — Field Work"
                        : selectedDutyMode === "emergency_callout"
                          ? "Clock In — Emergency Call-Out"
                          : "Clock In — Office Shift"}
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Clean, Structured Clock-Out Confirmation Dialog */}
      <Dialog open={clockOutDialogOpen} onOpenChange={setClockOutDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-navy">Confirm Clock-Out</DialogTitle>
            <DialogDescription>
              Verify your shift duration and end-of-day location. Field staff can clock out directly on-site with GPS
              without returning to Avenor HQ.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            {/* Shift Summary Strip with Automatic 1h Break & Office-Close OT Preview */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs space-y-2.5">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <p className="text-muted-foreground">Duty</p>
                  <p className="font-semibold text-navy mt-0.5 truncate">{activeModeInfo.label}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Clocked In</p>
                  <p className="font-semibold font-mono tabular-nums text-navy mt-0.5">
                    {formatTimeShort(checkInTime)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Gross Time</p>
                  <p className="font-semibold font-mono tabular-nums text-navy mt-0.5">
                    {formatClockDuration(clockOutPreview?.grossSeconds ?? elapsedTime)}
                  </p>
                </div>
              </div>

              {clockOutPreview && (
                <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-200/80">
                  <div>
                    <p className="text-muted-foreground">Break Deducted</p>
                    <p className="font-semibold font-mono tabular-nums text-navy mt-0.5">
                      {formatReadableDuration(clockOutPreview.effectiveBreakSeconds)}
                    </p>
                    {clockOutPreview.autoBreakApplied && (
                      <p className="text-[10px] text-amber-700 font-medium">
                        1h auto-deducted ({breakWindowLabel})
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-muted-foreground">Net Worked</p>
                    <p className="font-semibold font-mono tabular-nums text-emerald-700 mt-0.5">
                      {formatReadableDuration(clockOutPreview.netWorkedSeconds)}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Overtime</p>
                    <p className="font-semibold font-mono tabular-nums text-purple-700 mt-0.5">
                      {clockOutPreview.overtimeSeconds > 0
                        ? formatReadableDuration(clockOutPreview.overtimeSeconds)
                        : "0m"}
                    </p>
                    {clockOutPreview.overtimeSeconds > 0 && clockOutPreview.effectiveOvertimeStart && (
                      <p className="text-[10px] text-purple-700">
                        From {formatScheduleTime(schedulePolicy.workEndTime)}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Post-Closing Overtime Confirmation Toggle: protects against accidental OT if worker didn't work OT */}
              {clockOutPreview && activeDutyMode !== "emergency_callout" && clockOutPreview.isPastOfficeClose && (
                <div className="flex items-start justify-between gap-3 pt-2.5 border-t border-slate-200/80">
                  <div className="space-y-0.5">
                    <Label htmlFor="confirmOtSwitch" className="text-xs font-medium text-navy cursor-pointer">
                      Count time after {formatScheduleTime(schedulePolicy.workEndTime)} as Overtime
                    </Label>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      {confirmPostCloseOvertime
                        ? `Overtime starts immediately after closing (${formatScheduleTime(schedulePolicy.workEndTime)}): ${formatReadableDuration(clockOutPreview.rawPostCloseSeconds)}.`
                        : "Overtime excluded (0m recorded) — use this if you did not work overtime or forgot to clock out at closing."}
                    </p>
                  </div>
                  <Switch
                    id="confirmOtSwitch"
                    checked={confirmPostCloseOvertime}
                    onCheckedChange={setConfirmPostCloseOvertime}
                  />
                </div>
              )}
            </div>

            {/* Clean Segmented Clock-Out Mode Switch */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-slate-700">Clock-Out Method</Label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => handleSwitchClockOutMethod("office")}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap",
                    clockOutMethod === "office"
                      ? "bg-white text-navy shadow-xs"
                      : "text-slate-600 hover:text-slate-900",
                  )}
                >
                  <Building2 className="h-3.5 w-3.5 text-steel-blue" />
                  Office Clock-Out
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchClockOutMethod("field")}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap",
                    clockOutMethod === "field"
                      ? "bg-white text-sky-950 shadow-xs"
                      : "text-slate-600 hover:text-slate-900",
                  )}
                >
                  <MapPin className="h-3.5 w-3.5 text-sky-600" />
                  Field Clock-Out
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="checkOutLocation" className="text-xs font-medium text-slate-700">
                {clockOutMethod === "field" ? "End-of-Day Field Site / Community" : "Office Branch"}
              </Label>
              <Input
                id="checkOutLocation"
                value={checkOutLocationInput}
                onChange={(e) => setCheckOutLocationInput(e.target.value)}
                placeholder={
                  clockOutMethod === "field"
                    ? "e.g., Dansoman Substation, Kaneshie Market"
                    : "Avenor Office"
                }
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-medium text-slate-700">
                  {clockOutMethod === "field"
                    ? "End-of-Day GPS Coordinates"
                    : "GPS Coordinates (Optional)"}
                </Label>
                <button
                  type="button"
                  onClick={() => setShowManualCoords((prev) => !prev)}
                  className="text-[11px] font-medium text-steel-blue hover:underline"
                >
                  {showManualCoords ? "Hide manual entry" : "Enter manually"}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => captureCoordinates("checkout")}
                  disabled={capturingCheckOutGps}
                  className="h-9 flex-1 border-slate-300 text-slate-700 hover:bg-slate-50 font-normal"
                >
                  {capturingCheckOutGps ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Navigation className="mr-1.5 h-3.5 w-3.5 text-steel-blue" />
                  )}
                  {capturingCheckOutGps ? (
                    "Acquiring GPS..."
                  ) : checkOutLatitude !== null && checkOutLongitude !== null ? (
                    <span className="font-mono tabular-nums text-xs">
                      {checkOutLatitude.toFixed(5)}, {checkOutLongitude.toFixed(5)}
                    </span>
                  ) : (
                    "Capture Field GPS"
                  )}
                </Button>
                {clockOutMethod === "field" && latitude !== null && longitude !== null && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleUseCheckInCoords}
                    className="h-9 px-2.5 text-xs whitespace-nowrap"
                    title="Copy Check-In GPS coordinates if finishing at the same site"
                  >
                    Use Check-In GPS
                  </Button>
                )}
                {checkOutLatitude !== null && checkOutLongitude !== null && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                )}
              </div>

              {showManualCoords && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="space-y-1">
                    <Label htmlFor="manualOutLat" className="text-[11px] text-muted-foreground">
                      Latitude (-90 to 90)
                    </Label>
                    <Input
                      id="manualOutLat"
                      inputMode="decimal"
                      value={manualOutLat}
                      onChange={(e) => {
                        setManualOutLat(e.target.value)
                        setCheckOutGpsError(null)
                      }}
                      placeholder="e.g., 5.571800"
                      className="h-8 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="manualOutLng" className="text-[11px] text-muted-foreground">
                      Longitude (-180 to 180)
                    </Label>
                    <Input
                      id="manualOutLng"
                      inputMode="decimal"
                      value={manualOutLng}
                      onChange={(e) => {
                        setManualOutLng(e.target.value)
                        setCheckOutGpsError(null)
                      }}
                      placeholder="e.g., -0.217900"
                      className="h-8 text-xs font-mono tabular-nums"
                    />
                  </div>
                </div>
              )}

              {checkOutGpsError && <p className="text-xs text-amber-700">{checkOutGpsError}</p>}

              {checkOutLatitude !== null && checkOutLongitude !== null && (
                <div className="pt-1 space-y-1.5">
                  {checkOutOsmPlace && !checkOutOsmPlace.fallback && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-sky-700">
                        OSM Area: {checkOutOsmPlace.label}
                      </span>
                      {checkOutLocationInput !== checkOutOsmPlace.label && (
                        <button
                          type="button"
                          onClick={() => setCheckOutLocationInput(checkOutOsmPlace.label)}
                          className="font-medium text-steel-blue hover:underline"
                        >
                          Use as site name
                        </button>
                      )}
                    </div>
                  )}
                  <OsmMapView
                    pins={[
                      ...(latitude !== null && longitude !== null
                        ? [
                            {
                              id: "checkout-modal-start",
                              lat: latitude,
                              lng: longitude,
                              title: "Start-of-Shift Pin",
                              subtitle: locationInput || "Check-In Site",
                              variant: "start" as const,
                            },
                          ]
                        : []),
                      {
                        id: "checkout-modal-end",
                        lat: checkOutLatitude,
                        lng: checkOutLongitude,
                        title: checkOutLocationInput.trim() || "End-of-Day Clock-Out Pin",
                        subtitle:
                          checkOutOsmPlace && !checkOutOsmPlace.fallback
                            ? checkOutOsmPlace.label
                            : "Verified End-of-Day GPS Pin",
                        badgeText: "Clock-Out",
                        variant: "end",
                      },
                    ]}
                    routeCoordinates={
                      latitude !== null && longitude !== null
                        ? [
                            [latitude, longitude],
                            [checkOutLatitude, checkOutLongitude],
                          ]
                        : undefined
                    }
                    showHqGeofence={true}
                    height={155}
                    showLegend={true}
                  />
                </div>
              )}
            </div>

            {clockOutMethod === "field" && (
              <div className="space-y-1.5">
                <Label htmlFor="checkOutNote" className="text-xs font-medium text-slate-700">
                  End-of-Day Completion Note (Optional)
                </Label>
                <Input
                  id="checkOutNote"
                  value={checkOutNoteInput}
                  onChange={(e) => setCheckOutNoteInput(e.target.value)}
                  placeholder="e.g., Completed 42 readable meter inspections on Route B"
                  className="h-9 text-sm"
                />
              </div>
            )}

            {(clockOutMethod === "field" || hasMidShiftFieldSegment) && (
              <p className="text-[11px] text-slate-600">
                Your shift timeframe, duty transitions, GPS coordinates, and timestamp will be anchored on Ethereum
                Sepolia and moved to <strong className="text-navy">Pending Approval</strong> for one-step supervisor
                review.
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setClockOutDialogOpen(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleClockOut()}
              disabled={busy}
            >
              {busy ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Anchoring Clock-Out...
                </>
              ) : clockOutMethod === "field" ? (
                "Confirm Field Clock-Out"
              ) : (
                "Confirm Clock-Out"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mid-Shift Duty Switch Dialog */}
      <Dialog open={switchDutyDialogOpen} onOpenChange={setSwitchDutyDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-navy flex items-center gap-2">
              <ArrowRightLeft className="h-4 w-4 text-steel-blue" />
              Switch Duty Mid-Shift
            </DialogTitle>
            <DialogDescription>
              Log a transition between Office, Field Work, and Emergency Call-Out inside today&apos;s active shift
              without clocking out.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-slate-700">New Duty Mode</Label>
              <div className="grid grid-cols-1 gap-2">
                {(["office", "field_work", "emergency_callout"] as AttendanceDutyMode[]).map((mode) => {
                  const meta = DUTY_META[mode]
                  const Icon = meta.icon
                  const isCurrent = mode === activeDutyMode
                  const isSelected = mode === switchTargetMode
                  return (
                    <button
                      key={mode}
                      type="button"
                      disabled={isCurrent}
                      onClick={() => handleSelectSwitchTarget(mode)}
                      className={cn(
                        "flex items-center justify-between gap-2.5 rounded-lg border px-3.5 py-2.5 text-left transition-colors",
                        isCurrent
                          ? "border-slate-200 bg-slate-100/70 text-slate-400 cursor-not-allowed"
                          : isSelected
                            ? meta.activeSurface
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                      )}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Icon className={cn("h-4 w-4 shrink-0 mt-0.5", isCurrent ? "text-slate-400" : meta.accentText)} />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold">{meta.label}</div>
                          <div className="text-[11px] text-muted-foreground">{meta.shortDesc}</div>
                        </div>
                      </div>
                      {isCurrent && (
                        <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500 shrink-0">
                          Current
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="switchLocation" className="text-xs font-medium text-slate-700">
                {switchTargetMode === "office" ? "Office Branch" : "Destination / Substation / Community"}
              </Label>
              <Input
                id="switchLocation"
                value={switchLocationInput}
                onChange={(e) => setSwitchLocationInput(e.target.value)}
                placeholder={
                  switchTargetMode === "office"
                    ? "Avenor Office"
                    : "e.g., Kaneshie Substation, Odorkor Market Feeder 4"
                }
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-slate-700">
                {switchTargetMode === "office" ? "GPS Pin (Optional)" : "Dispatch GPS Coordinates (Recommended)"}
              </Label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => captureCoordinates("switch")}
                  disabled={capturingSwitchGps}
                  className="h-9 flex-1 border-slate-300 text-slate-700 hover:bg-slate-50 font-normal"
                >
                  {capturingSwitchGps ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Navigation className="mr-1.5 h-3.5 w-3.5 text-steel-blue" />
                  )}
                  {capturingSwitchGps ? (
                    "Acquiring GPS..."
                  ) : switchLatitude !== null && switchLongitude !== null ? (
                    <span className="font-mono tabular-nums text-xs">
                      {switchLatitude.toFixed(5)}, {switchLongitude.toFixed(5)}
                    </span>
                  ) : (
                    "Capture Current GPS"
                  )}
                </Button>
                {switchLatitude !== null && switchLongitude !== null && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-9 px-2 text-xs text-muted-foreground"
                    onClick={() => {
                      setSwitchLatitude(null)
                      setSwitchLongitude(null)
                    }}
                  >
                    Clear
                  </Button>
                )}
              </div>
              {switchGpsError && <p className="text-xs text-amber-700">{switchGpsError}</p>}

              {switchLatitude !== null && switchLongitude !== null && (
                <div className="pt-1 space-y-1.5">
                  {switchOsmPlace && !switchOsmPlace.fallback && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-emerald-700">
                        OSM Area: {switchOsmPlace.label}
                      </span>
                      {switchLocationInput !== switchOsmPlace.label && (
                        <button
                          type="button"
                          onClick={() => setSwitchLocationInput(switchOsmPlace.label)}
                          className="font-medium text-steel-blue hover:underline"
                        >
                          Use as destination
                        </button>
                      )}
                    </div>
                  )}
                  <OsmMapView
                    pins={[
                      {
                        id: "switch-preview",
                        lat: switchLatitude,
                        lng: switchLongitude,
                        title: switchLocationInput.trim() || "Mid-Shift Switch Pin",
                        subtitle:
                          switchOsmPlace && !switchOsmPlace.fallback
                            ? switchOsmPlace.label
                            : "Mid-Shift GPS Pin",
                        variant: switchTargetMode === "emergency_callout" ? "emergency" : "waypoint",
                      },
                    ]}
                    showHqGeofence={true}
                    height={145}
                    showLegend={false}
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="switchNote" className="text-xs font-medium text-slate-700">
                Transition / Dispatch Note (Optional)
              </Label>
              <Input
                id="switchNote"
                value={switchNoteInput}
                onChange={(e) => setSwitchNoteInput(e.target.value)}
                placeholder={
                  switchTargetMode === "office"
                    ? "e.g., Returned to Avenor HQ after meter audit"
                    : switchTargetMode === "emergency_callout"
                      ? "e.g., Urgent transformer fault dispatch — Dansoman"
                      : "e.g., Leaving office for postpaid meter verification"
                }
                className="h-9 text-sm"
              />
            </div>

            {switchTargetMode !== "office" && (
              <p className="text-[11px] text-slate-600">
                Your shift timer continues uninterrupted. Because this shift includes a field segment, your full duty
                timeline will be submitted for supervisor verification when you clock out.
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSwitchDutyDialogOpen(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-steel-blue hover:bg-steel-blue/90 text-white"
              onClick={() => void handleConfirmSwitchDuty()}
              disabled={busy || switchTargetMode === activeDutyMode}
            >
              {busy ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Logging Transition...
                </>
              ) : switchTargetMode === "office" ? (
                "Confirm Return to Office"
              ) : (
                `Switch to ${DUTY_META[switchTargetMode].label}`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
