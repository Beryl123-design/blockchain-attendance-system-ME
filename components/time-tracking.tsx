"use client"

import { useState, useEffect, useCallback } from "react"
import {
  Clock,
  Coffee,
  LogOut,
  StopCircle,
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
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog"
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
  type SchedulePolicy,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

interface TimeTrackingProps {
  employeeRole: "executive" | "department_head" | "employee" | "supervisor" | "hr" | "admin"
}

type ShiftStatus = "out" | "in" | "field_work" | "emergency" | "break" | "overtime"

export function TimeTracking({ employeeRole }: TimeTrackingProps) {
  const { profile } = useAuth()
  const [status, setStatus] = useState<ShiftStatus>("out")
  const [selectedDutyMode, setSelectedDutyMode] = useState<AttendanceDutyMode>("office")
  const [activeDutyMode, setActiveDutyMode] = useState<AttendanceDutyMode>("office")
  const [schedulePolicy, setSchedulePolicy] = useState<SchedulePolicy>(DEFAULT_SCHEDULE_POLICY)

  const [checkInTime, setCheckInTime] = useState<Date | null>(null)
  const [checkOutTime, setCheckOutTime] = useState<Date | null>(null)
  const [breakStartTime, setBreakStartTime] = useState<Date | null>(null)
  const [totalBreakTime, setTotalBreakTime] = useState(0)
  const [overtimeStartTime, setOvertimeStartTime] = useState<Date | null>(null)
  const [elapsedTime, setElapsedTime] = useState(0)
  const [breakTimeLeft, setBreakTimeLeft] = useState(3600)
  const [showBreakWarning, setShowBreakWarning] = useState(false)

  const [currentRecordId, setCurrentRecordId] = useState<string | null>(null)
  const [recordHash, setRecordHash] = useState<string | null>(null)
  const [recordTxHash, setRecordTxHash] = useState<string | null>(null)
  const [checkOutTxHash, setCheckOutTxHash] = useState<string | null>(null)
  const [approvalStatus, setApprovalStatus] = useState<AttendanceApprovalStatus>("not_required")

  // Check-in location / GPS / fault note
  const [locationInput, setLocationInput] = useState("Avenor Office")
  const [latitude, setLatitude] = useState<number | null>(null)
  const [longitude, setLongitude] = useState<number | null>(null)
  const [faultNote, setFaultNote] = useState("")
  const [capturingGps, setCapturingGps] = useState(false)
  const [gpsError, setGpsError] = useState<string | null>(null)

  // Check-out dialog state (supports field clock-out)
  const [checkOutDialogOpen, setCheckOutDialogOpen] = useState(false)
  const [clockOutMethod, setClockOutMethod] = useState<"office" | "field">("office")
  const [checkOutLocationInput, setCheckOutLocationInput] = useState("")
  const [checkOutLatitude, setCheckOutLatitude] = useState<number | null>(null)
  const [checkOutLongitude, setCheckOutLongitude] = useState<number | null>(null)
  const [capturingCheckOutGps, setCapturingCheckOutGps] = useState(false)
  const [checkOutGpsError, setCheckOutGpsError] = useState<string | null>(null)

  const [currentDateLabel, setCurrentDateLabel] = useState("")
  const [busy, setBusy] = useState(false)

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

  const gracePeriodsInMinutes: Record<TimeTrackingProps["employeeRole"], number> = {
    executive: 30,
    department_head: 30,
    admin: 30,
    hr: 20,
    supervisor: 20,
    employee: 15,
  }

  useEffect(() => {
    const fetchInitialData = async () => {
      if (!profile) return
      try {
        const [policy, response] = await Promise.all([
          getSchedulePolicy().catch(() => DEFAULT_SCHEDULE_POLICY),
          getAttendanceRecords({ userId: profile.uid }),
        ])
        setSchedulePolicy(policy)

        if (response.records && response.records.length > 0) {
          // Find any currently open shift (covers overnight emergency call-outs as well as today's shift)
          const ongoingRecord = response.records.find((record) => !record.checkOut && record.status !== "out")
          if (ongoingRecord) {
            const restoredDuty: AttendanceDutyMode =
              ongoingRecord.dutyMode ||
              (ongoingRecord.status === "field_work"
                ? "field_work"
                : ongoingRecord.status === "emergency"
                  ? "emergency_callout"
                  : "office")
            setCurrentRecordId(ongoingRecord.id)
            setCheckInTime(new Date(ongoingRecord.checkIn))
            setRecordHash(ongoingRecord.blockchainHash || null)
            setRecordTxHash(ongoingRecord.txHash || null)
            setCheckOutTxHash(ongoingRecord.checkOutTxHash || null)
            setActiveDutyMode(restoredDuty)
            setSelectedDutyMode(restoredDuty)
            setLocationInput(ongoingRecord.location || (restoredDuty === "office" ? "Avenor Office" : ""))
            setLatitude(ongoingRecord.latitude ?? null)
            setLongitude(ongoingRecord.longitude ?? null)
            setFaultNote(ongoingRecord.faultNote || "")
            setApprovalStatus(ongoingRecord.approvalStatus || "not_required")
            setClockOutMethod(restoredDuty === "office" ? "office" : "field")
            setCheckOutLocationInput(ongoingRecord.location || "")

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
            if (ongoingRecord.breakStartTime) {
              setBreakStartTime(new Date(ongoingRecord.breakStartTime))
            }
            if (ongoingRecord.totalBreakTime) {
              setTotalBreakTime(ongoingRecord.totalBreakTime)
            }
            if (ongoingRecord.overtimeStartTime) {
              setOvertimeStartTime(new Date(ongoingRecord.overtimeStartTime))
            }
          }
        }
      } catch (error) {
        console.error("Error fetching attendance data:", error)
      }
    }

    void fetchInitialData()
  }, [profile])

  const captureCoordinates = (target: "checkin" | "checkout") => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      const msg = "Geolocation is not supported by this browser."
      if (target === "checkin") setGpsError(msg)
      else setCheckOutGpsError(msg)
      return
    }

    if (target === "checkin") {
      setCapturingGps(true)
      setGpsError(null)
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
        } else {
          setCheckOutLatitude(lat)
          setCheckOutLongitude(lng)
          setCapturingCheckOutGps(false)
        }
        toast({
          title: "GPS Coordinates Captured",
          description: `Pinned ${lat.toFixed(5)}, ${lng.toFixed(5)} for cryptographic anchoring.`,
        })
      },
      (err) => {
        const msg =
          err.code === err.PERMISSION_DENIED
            ? "Location permission denied. You can still enter your community/site name manually."
            : "Could not acquire GPS fix. Enter your site or community name and continue."
        if (target === "checkin") {
          setGpsError(msg)
          setCapturingGps(false)
        } else {
          setCheckOutGpsError(msg)
          setCapturingCheckOutGps(false)
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }

  const handleSelectDutyMode = (mode: AttendanceDutyMode) => {
    setSelectedDutyMode(mode)
    if (mode === "office" && !locationInput.trim()) {
      setLocationInput("Avenor Office")
    } else if (mode !== "office" && locationInput === "Avenor Office") {
      setLocationInput("")
    }
  }

  const formatTime = (seconds: number): string => {
    const s = Math.max(0, Math.floor(seconds))
    const hours = Math.floor(s / 3600)
    const minutes = Math.floor((s % 3600) / 60)
    const secs = s % 60
    return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
  }

  const formatDateTime = (date: Date | null): string => {
    if (!date) return "-"
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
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
      const breakDuration = Math.floor((now.getTime() - breakStartTime.getTime()) / 1000)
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
      setShowBreakWarning(false)

      toast({ title: "Break Ended", description: "Your break has ended and your shift has resumed." })
    } catch (error) {
      console.error("Break end error:", error)
      toast({
        title: "Failed to End Break",
        description: "Failed to record break end. Please try again.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }, [currentRecordId, breakStartTime, totalBreakTime, getActiveWorkingStatus])

  const handleStartOvertime = useCallback(async () => {
    if (!currentRecordId) return
    setBusy(true)
    try {
      const now = new Date()
      await recordAttendance({
        id: currentRecordId,
        status: "overtime",
        overtimeStartTime: now.toISOString(),
      })

      setStatus("overtime")
      setOvertimeStartTime(now)
      setCheckOutDialogOpen(false)
      toast({
        title: "Overtime Started",
        description: `Your overtime started at ${formatDateTime(now)}.`,
      })
    } catch (error) {
      console.error("Overtime start error:", error)
      toast({
        title: "Failed to Start Overtime",
        description: "Failed to record overtime start.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }, [currentRecordId])

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined

    if (status === "in" || status === "field_work" || status === "emergency" || status === "overtime") {
      timer = setInterval(() => {
        if (checkInTime) {
          const now = new Date()
          const elapsed = Math.floor((now.getTime() - checkInTime.getTime()) / 1000)
          setElapsedTime(elapsed)

          // Auto-transition to overtime only for standard office shifts past 9 hours (08:00-17:00)
          if (status === "in" && activeDutyMode === "office" && elapsed >= 32400) {
            void handleStartOvertime()
          }
        }
      }, 1000)
    } else if (status === "break" && breakStartTime) {
      timer = setInterval(() => {
        const now = new Date()
        const breakElapsed = Math.floor((now.getTime() - breakStartTime.getTime()) / 1000)
        const timeLeft = 3600 - breakElapsed - totalBreakTime
        setBreakTimeLeft(timeLeft)

        if (timeLeft <= 300 && !showBreakWarning) {
          setShowBreakWarning(true)
        }

        const graceSeconds = gracePeriodsInMinutes[employeeRole] * 60
        if (timeLeft < -graceSeconds) {
          void handleBreakEnd()
        }
      }, 1000)
    }

    return () => {
      if (timer) clearInterval(timer)
    }
  }, [
    status,
    activeDutyMode,
    checkInTime,
    breakStartTime,
    totalBreakTime,
    employeeRole,
    showBreakWarning,
    handleBreakEnd,
    handleStartOvertime,
  ])

  const handleCheckIn = async () => {
    if (!profile) return
    setBusy(true)
    try {
      const now = new Date()
      const initialStatus: ShiftStatus =
        selectedDutyMode === "field_work"
          ? "field_work"
          : selectedDutyMode === "emergency_callout"
            ? "emergency"
            : "in"
      const initialApproval: AttendanceApprovalStatus =
        selectedDutyMode === "emergency_callout" && schedulePolicy.requireEmergencyApproval
          ? "pending"
          : "not_required"
      const cleanLocation =
        locationInput.trim() || (selectedDutyMode === "office" ? "Avenor Office" : "Field Site")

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
        approvalStatus: initialApproval,
      })

      setStatus(initialStatus)
      setActiveDutyMode(selectedDutyMode)
      setCheckInTime(now)
      setCheckOutTime(null)
      setCheckOutTxHash(null)
      setElapsedTime(0)
      setTotalBreakTime(0)
      setCurrentRecordId(response.record.id)
      setRecordHash(response.record.blockchainHash || null)
      setRecordTxHash(response.record.txHash || null)
      setApprovalStatus(response.record.approvalStatus || initialApproval)
      setClockOutMethod(selectedDutyMode === "office" ? "office" : "field")
      setCheckOutLocationInput(cleanLocation)
      setCheckOutLatitude(null)
      setCheckOutLongitude(null)

      const modeLabel =
        selectedDutyMode === "field_work"
          ? "Field Work"
          : selectedDutyMode === "emergency_callout"
            ? "Emergency Call-Out"
            : "Office Shift"

      await createAuditLog({
        eventType: "Attendance Check-In",
        description: response.record.txHash
          ? `${profile.name} started ${modeLabel} at ${cleanLocation} (${formatDateTime(now)}, Sepolia tx ${response.record.txHash.slice(0, 12)}...)`
          : `${profile.name} started ${modeLabel} at ${cleanLocation} (${formatDateTime(now)})`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: response.record.txHash ? `${modeLabel} Anchored On-Chain` : `${modeLabel} Started`,
        description:
          initialApproval === "pending"
            ? `Checked in at ${formatDateTime(now)}. Queued for Supervisor approval.`
            : response.record.txHash
              ? `Checked in at ${formatDateTime(now)} and anchored on Ethereum Sepolia.`
              : `Checked in at ${formatDateTime(now)} and hashed to database.`,
      })
    } catch (error) {
      console.error("Check-in error:", error)
      toast({
        title: "Check-in Failed",
        description: error instanceof Error ? error.message : "Failed to record check-in.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }

  const handleCheckOut = async () => {
    if (!currentRecordId || !profile) return
    setBusy(true)
    try {
      const now = new Date()
      let overtimeDuration = 0
      if (overtimeStartTime) {
        overtimeDuration = Math.floor((now.getTime() - overtimeStartTime.getTime()) / 1000)
      }

      const finalLocation =
        checkOutLocationInput.trim() ||
        (clockOutMethod === "field" ? locationInput.trim() || "Field Site" : "Avenor Office")

      const response = await recordAttendance({
        id: currentRecordId,
        checkOut: now.toISOString(),
        totalBreakTime,
        overtime: overtimeDuration,
        status: "out",
        clockOutMethod,
        checkOutLocation: finalLocation,
        checkOutLatitude: checkOutLatitude,
        checkOutLongitude: checkOutLongitude,
      })

      setStatus("out")
      setCheckOutTime(now)
      setOvertimeStartTime(null)
      setCurrentRecordId(null)
      setCheckOutTxHash(response.record.checkOutTxHash || null)
      setCheckOutDialogOpen(false)

      const methodLabel = clockOutMethod === "field" ? "Field Clock-Out" : "Office Clock-Out"
      const coordTag =
        checkOutLatitude !== null && checkOutLongitude !== null
          ? ` [${checkOutLatitude.toFixed(4)}, ${checkOutLongitude.toFixed(4)}]`
          : ""

      await createAuditLog({
        eventType: "Attendance Check-Out",
        description: response.record.checkOutTxHash
          ? `${profile.name} completed ${methodLabel} at ${finalLocation}${coordTag} (${formatDateTime(now)}, Sepolia tx ${response.record.checkOutTxHash.slice(0, 12)}...)`
          : `${profile.name} completed ${methodLabel} at ${finalLocation}${coordTag} (${formatDateTime(now)})`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: response.record.checkOutTxHash
          ? `${methodLabel} Anchored On-Chain`
          : `${methodLabel} Recorded`,
        description: response.record.checkOutTxHash
          ? `Checked out from ${finalLocation} at ${formatDateTime(now)} and anchored on Ethereum Sepolia.`
          : `Checked out from ${finalLocation} at ${formatDateTime(now)}.`,
      })
    } catch (error) {
      console.error("Check-out error:", error)
      toast({
        title: "Check-out Failed",
        description: error instanceof Error ? error.message : "Failed to record check-out.",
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
      setShowBreakWarning(false)

      toast({
        title: "Break Started",
        description: `Your break started at ${formatDateTime(now)}.`,
      })
    } catch (error) {
      console.error("Break start error:", error)
      toast({
        title: "Failed to Start Break",
        description: "Failed to record break start.",
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }

  const getStatusBadge = () => {
    switch (status) {
      case "in":
        return <Badge className="bg-green-100 text-green-800">Office Shift</Badge>
      case "field_work":
        return <Badge className="bg-sky-100 text-sky-800">Field Work</Badge>
      case "emergency":
        return <Badge className="bg-amber-100 text-amber-900">Emergency Call-Out</Badge>
      case "break":
        return <Badge className="bg-yellow-100 text-yellow-800">On Break</Badge>
      case "overtime":
        return <Badge className="bg-purple-100 text-purple-800">Overtime</Badge>
      default:
        return <Badge className="bg-red-100 text-red-800">Checked Out</Badge>
    }
  }

  const formatScheduleTime = (time24: string) => {
    const [hStr, mStr] = time24.split(":")
    const h = Number(hStr)
    if (Number.isNaN(h)) return time24
    const suffix = h >= 12 ? "PM" : "AM"
    const h12 = h % 12 === 0 ? 12 : h % 12
    return `${h12}:${mStr || "00"} ${suffix}`
  }

  return (
    <Card className="border-steel-blue">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-navy">Time &amp; Field Dispatch Tracking</CardTitle>
            <CardDescription>
              {currentDateLabel} · Standard ECG Hours: {formatScheduleTime(schedulePolicy.workStartTime)} –{" "}
              {formatScheduleTime(schedulePolicy.workEndTime)}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {approvalStatus === "pending" && (
              <Badge className="bg-amber-50 text-amber-800 border border-amber-300">
                Pending Supervisor Approval
              </Badge>
            )}
            {approvalStatus === "approved" && (
              <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-300">
                Call-Out Approved
              </Badge>
            )}
            {getStatusBadge()}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 rounded-lg border border-steel-blue/30 p-4">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Check-in Time</p>
              <p className="text-lg font-bold text-navy">{formatDateTime(checkInTime)}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-muted-foreground">Check-out Time</p>
              <p className="text-lg font-bold text-navy">{formatDateTime(checkOutTime)}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-muted-foreground">Elapsed Time</p>
              <p className="text-lg font-bold text-navy">{status !== "out" ? formatTime(elapsedTime) : "-"}</p>
            </div>
            <div>
              <p className="text-sm font-medium text-muted-foreground">Break Time Used</p>
              <p className="text-lg font-bold text-navy">{status !== "out" ? formatTime(totalBreakTime) : "-"}</p>
            </div>
          </div>

          {/* Pre-Check-In Duty Mode & GPS Selector */}
          {status === "out" && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Select Duty Mode
                </Label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectDutyMode("office")}
                    className={cn(
                      "flex items-center gap-2 rounded-md border px-3 py-2.5 text-left text-xs transition-colors",
                      selectedDutyMode === "office"
                        ? "border-steel-blue bg-blue-50 text-navy font-semibold"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                    )}
                  >
                    <Building2 className="h-4 w-4 shrink-0 text-steel-blue" />
                    <div>
                      <div>Office Shift</div>
                      <div className="text-[11px] font-normal text-muted-foreground">Avenor / 8 AM – 5 PM</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectDutyMode("field_work")}
                    className={cn(
                      "flex items-center gap-2 rounded-md border px-3 py-2.5 text-left text-xs transition-colors",
                      selectedDutyMode === "field_work"
                        ? "border-sky-600 bg-sky-50 text-sky-950 font-semibold"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                    )}
                  >
                    <Briefcase className="h-4 w-4 shrink-0 text-sky-600" />
                    <div>
                      <div>Field Work</div>
                      <div className="text-[11px] font-normal text-muted-foreground">Meter reading / audit</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectDutyMode("emergency_callout")}
                    className={cn(
                      "flex items-center gap-2 rounded-md border px-3 py-2.5 text-left text-xs transition-colors",
                      selectedDutyMode === "emergency_callout"
                        ? "border-amber-600 bg-amber-50 text-amber-950 font-semibold"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                    )}
                  >
                    <Zap className="h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      <div>Emergency Call-Out</div>
                      <div className="text-[11px] font-normal text-muted-foreground">24/7 outage dispatch</div>
                    </div>
                  </button>
                </div>
              </div>

              {selectedDutyMode === "emergency_callout" && (
                <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>
                    {schedulePolicy.requireEmergencyApproval
                      ? "Emergency call-outs are logged immediately on-chain and queued for Supervisor approval."
                      : "Emergency call-out mode active. Supervisor approval is currently optional."}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="checkInLocation" className="text-xs">
                    Location / Community Area
                  </Label>
                  <Input
                    id="checkInLocation"
                    value={locationInput}
                    onChange={(e) => setLocationInput(e.target.value)}
                    placeholder={
                      selectedDutyMode === "office"
                        ? "Avenor Office"
                        : "e.g., Kaneshie, Dansoman, Ablekuma"
                    }
                    className="h-9 bg-white text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">GPS Coordinates (Optional)</Label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => captureCoordinates("checkin")}
                      disabled={capturingGps}
                      className="h-9 flex-1 bg-white border-steel-blue/40 text-steel-blue"
                    >
                      {capturingGps ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Navigation className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      {latitude !== null && longitude !== null
                        ? `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`
                        : "Capture GPS"}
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

              {selectedDutyMode !== "office" && (
                <div className="space-y-1.5">
                  <Label htmlFor="faultNote" className="text-xs">
                    {selectedDutyMode === "emergency_callout"
                      ? "Outage / Fault Dispatch Note"
                      : "Field Assignment Note"}
                  </Label>
                  <Input
                    id="faultNote"
                    value={faultNote}
                    onChange={(e) => setFaultNote(e.target.value)}
                    placeholder={
                      selectedDutyMode === "emergency_callout"
                        ? "e.g., Overhead feeder fault near Odorkor Market"
                        : "e.g., Postpaid meter reading route — Sowutuom"
                    }
                    className="h-9 bg-white text-sm"
                  />
                </div>
              )}
            </div>
          )}

          {/* Active Shift Location & Field Details */}
          {status !== "out" && (locationInput || latitude !== null || faultNote) && (
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-navy">
                  <MapPin className="h-3.5 w-3.5 text-steel-blue" />
                  {locationInput || "Active Site"}
                </span>
                {latitude !== null && longitude !== null && (
                  <span className="font-mono text-[11px] text-slate-600">
                    GPS: {latitude.toFixed(5)}, {longitude.toFixed(5)}
                  </span>
                )}
              </div>
              {faultNote && <p className="text-slate-600 pl-5">Note: {faultNote}</p>}
            </div>
          )}

          {/* Blockchain Anchoring Proof */}
          {(recordHash || checkOutTxHash) && (
            <div className="space-y-1.5 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
              {recordHash && (
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span className="truncate font-mono">SHA-256 Hash: {recordHash}</span>
                </div>
              )}
              {recordTxHash && (
                <div className="flex items-center justify-between gap-2 pl-6">
                  <span className="font-medium text-emerald-900">Check-In Anchored on Sepolia</span>
                  <a
                    href={`https://sepolia.etherscan.io/tx/${recordTxHash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-steel-blue hover:underline shrink-0"
                  >
                    {recordTxHash.slice(0, 10)}...{recordTxHash.slice(-6)}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
              {checkOutTxHash && (
                <div className="flex items-center justify-between gap-2 pl-6">
                  <span className="font-medium text-emerald-900">
                    {clockOutMethod === "field" ? "Field Clock-Out Anchored" : "Check-Out Anchored"}
                  </span>
                  <a
                    href={`https://sepolia.etherscan.io/tx/${checkOutTxHash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-steel-blue hover:underline shrink-0"
                  >
                    {checkOutTxHash.slice(0, 10)}...{checkOutTxHash.slice(-6)}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            {status === "out" ? (
              <Button
                className="col-span-2 bg-steel-blue hover:bg-steel-blue/90"
                onClick={() => void handleCheckIn()}
                disabled={busy || !profile}
                aria-label="Check in to work"
              >
                <Clock className="mr-2 h-4 w-4" />
                {busy
                  ? "Recording & Anchoring..."
                  : selectedDutyMode === "field_work"
                    ? "Start Field Work Shift"
                    : selectedDutyMode === "emergency_callout"
                      ? "Log Emergency Call-Out"
                      : "Check In"}
              </Button>
            ) : (
              <>
                <Button
                  variant="outline"
                  onClick={() => void handleBreakStart()}
                  disabled={busy || status === "break" || totalBreakTime >= 3600}
                  className={cn(
                    "relative border-steel-blue text-steel-blue hover:bg-steel-blue/10",
                    breakTimeLeft < 0 && "border-red-500 text-red-600 hover:bg-red-50",
                  )}
                >
                  <Coffee className="mr-2 h-4 w-4" />
                  {status === "break" ? "On Break" : "Take Break"}
                </Button>
                {status === "break" ? (
                  <Button
                    variant="outline"
                    onClick={() => void handleBreakEnd()}
                    disabled={busy}
                    className="border-steel-blue text-steel-blue hover:bg-steel-blue/10"
                  >
                    <StopCircle className="mr-2 h-4 w-4" />
                    End Break
                  </Button>
                ) : (
                  <Dialog open={checkOutDialogOpen} onOpenChange={setCheckOutDialogOpen}>
                    <DialogTrigger asChild>
                      <Button variant="destructive" disabled={busy}>
                        <LogOut className="mr-2 h-4 w-4" />
                        {status === "overtime"
                          ? "End OT & Clock Out"
                          : activeDutyMode !== "office"
                            ? "Field / Office Clock Out"
                            : "Check Out"}
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-md">
                      <DialogHeader>
                        <DialogTitle>Confirm Shift Clock-Out</DialogTitle>
                        <DialogDescription>
                          Field and emergency staff can clock out directly from the field with GPS verification instead
                          of returning to the Avenor office.
                        </DialogDescription>
                      </DialogHeader>

                      <div className="space-y-4 py-2">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                            Clock-Out Location Mode
                          </Label>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setClockOutMethod("field")}
                              className={cn(
                                "flex items-center gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors",
                                clockOutMethod === "field"
                                  ? "border-sky-600 bg-sky-50 text-sky-950 font-semibold"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                              )}
                            >
                              <MapPin className="h-4 w-4 text-sky-600 shrink-0" />
                              <div>
                                <div>Field Clock-Out</div>
                                <div className="text-[11px] font-normal text-muted-foreground">End shift on-site</div>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setClockOutMethod("office")
                                if (!checkOutLocationInput.trim()) setCheckOutLocationInput("Avenor Office")
                              }}
                              className={cn(
                                "flex items-center gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors",
                                clockOutMethod === "office"
                                  ? "border-steel-blue bg-blue-50 text-navy font-semibold"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                              )}
                            >
                              <Building2 className="h-4 w-4 text-steel-blue shrink-0" />
                              <div>
                                <div>Office Clock-Out</div>
                                <div className="text-[11px] font-normal text-muted-foreground">Avenor HQ</div>
                              </div>
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="checkOutLocation" className="text-xs">
                            {clockOutMethod === "field" ? "Field Site / Community Name" : "Office Location"}
                          </Label>
                          <Input
                            id="checkOutLocation"
                            value={checkOutLocationInput}
                            onChange={(e) => setCheckOutLocationInput(e.target.value)}
                            placeholder={
                              clockOutMethod === "field"
                                ? "e.g., Dansoman Substation, Kaneshie"
                                : "Avenor Office"
                            }
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs">
                            {clockOutMethod === "field"
                              ? "Field GPS Coordinates (Recommended)"
                              : "GPS Coordinates (Optional)"}
                          </Label>
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => captureCoordinates("checkout")}
                              disabled={capturingCheckOutGps}
                              className="flex-1 border-steel-blue/40 text-steel-blue"
                            >
                              {capturingCheckOutGps ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Navigation className="mr-1.5 h-3.5 w-3.5" />
                              )}
                              {checkOutLatitude !== null && checkOutLongitude !== null
                                ? `${checkOutLatitude.toFixed(5)}, ${checkOutLongitude.toFixed(5)}`
                                : "Capture Current GPS"}
                            </Button>
                            {checkOutLatitude !== null && checkOutLongitude !== null && (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                            )}
                          </div>
                          {checkOutGpsError && <p className="text-xs text-amber-700">{checkOutGpsError}</p>}
                        </div>
                      </div>

                      <DialogFooter className="flex flex-col sm:flex-row sm:justify-between gap-2">
                        {status !== "overtime" && (
                          <Button
                            variant="outline"
                            onClick={() => void handleStartOvertime()}
                            disabled={busy}
                            className="bg-purple-50 text-purple-700 hover:bg-purple-100"
                          >
                            Start Overtime
                          </Button>
                        )}
                        <Button variant="destructive" onClick={() => void handleCheckOut()} disabled={busy}>
                          {busy
                            ? "Anchoring Clock-Out..."
                            : clockOutMethod === "field"
                              ? "Confirm Field Clock-Out"
                              : "Confirm Check Out"}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                )}
              </>
            )}
          </div>

          {status !== "out" && (
            <div className="space-y-4">
              {status === "break" && (
                <div
                  className={cn(
                    "rounded-lg p-4",
                    breakTimeLeft < 300 ? "bg-yellow-50" : "bg-blue-50",
                    breakTimeLeft < 0 ? "bg-red-50" : "",
                  )}
                >
                  <h4 className="text-sm font-medium">Break Time Status</h4>
                  <p className="text-xs">
                    {breakTimeLeft > 0
                      ? `Time remaining: ${formatTime(breakTimeLeft)}`
                      : `Grace period exceeded by ${formatTime(Math.abs(breakTimeLeft))}`}
                  </p>
                </div>
              )}

              {status === "overtime" && overtimeStartTime && (
                <div className="rounded-lg bg-purple-50 p-4">
                  <h4 className="text-sm font-medium text-purple-900">Overtime</h4>
                  <p className="text-xs text-purple-700">
                    Started at: {overtimeStartTime.toLocaleTimeString()}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
