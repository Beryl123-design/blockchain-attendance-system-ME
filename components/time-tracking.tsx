"use client"

import { useState, useEffect, useCallback } from "react"
import { Clock, Coffee, LogOut, StopCircle, ShieldCheck, ExternalLink } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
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
import { getAttendanceRecords, recordAttendance, createAuditLog } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

interface TimeTrackingProps {
  employeeRole: "executive" | "department_head" | "employee" | "supervisor" | "hr" | "admin"
}

export function TimeTracking({ employeeRole }: TimeTrackingProps) {
  const { profile } = useAuth()
  const [status, setStatus] = useState<"out" | "in" | "break" | "overtime">("out")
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
    const fetchAttendanceData = async () => {
      if (!profile) return
      try {
        const today = new Date().toISOString().split("T")[0]
        const response = await getAttendanceRecords({ userId: profile.uid, date: today })

        if (response.records && response.records.length > 0) {
          const ongoingRecord = response.records.find((record) => !record.checkOut)
          if (ongoingRecord) {
            setCurrentRecordId(ongoingRecord.id)
            setCheckInTime(new Date(ongoingRecord.checkIn))
            setRecordHash(ongoingRecord.blockchainHash || null)
            setRecordTxHash(ongoingRecord.txHash || null)
            setStatus(
              ongoingRecord.status === "break" ? "break" : ongoingRecord.status === "overtime" ? "overtime" : "in",
            )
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

    void fetchAttendanceData()
  }, [profile])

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

  const handleBreakEnd = useCallback(async () => {
    if (!currentRecordId || !breakStartTime) return
    setBusy(true)
    try {
      const now = new Date()
      const breakDuration = Math.floor((now.getTime() - breakStartTime.getTime()) / 1000)
      const newTotalBreakTime = totalBreakTime + breakDuration

      await recordAttendance({
        id: currentRecordId,
        status: "in",
        totalBreakTime: newTotalBreakTime,
        breakStartTime: null,
      })

      setStatus("in")
      setTotalBreakTime(newTotalBreakTime)
      setBreakStartTime(null)
      setShowBreakWarning(false)

      toast({ title: "Break Ended", description: "Your break has ended." })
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
  }, [currentRecordId, breakStartTime, totalBreakTime])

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

    if (status === "in" || status === "overtime") {
      timer = setInterval(() => {
        if (checkInTime) {
          const now = new Date()
          const elapsed = Math.floor((now.getTime() - checkInTime.getTime()) / 1000)
          setElapsedTime(elapsed)

          if (status !== "overtime" && elapsed >= 28800) {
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
  }, [status, checkInTime, breakStartTime, totalBreakTime, employeeRole, showBreakWarning, handleBreakEnd, handleStartOvertime])

  const handleCheckIn = async () => {
    if (!profile) return
    setBusy(true)
    try {
      const now = new Date()
      const response = await recordAttendance({
        userId: profile.uid,
        userName: profile.name,
        userEmail: profile.email,
        department: profile.department,
        date: now.toISOString().split("T")[0],
        checkIn: now.toISOString(),
        status: "in",
      })

      setStatus("in")
      setCheckInTime(now)
      setCheckOutTime(null)
      setElapsedTime(0)
      setTotalBreakTime(0)
      setCurrentRecordId(response.record.id)
      setRecordHash(response.record.blockchainHash || null)
      setRecordTxHash(response.record.txHash || null)

      await createAuditLog({
        eventType: "Attendance Check-In",
        description: response.record.txHash
          ? `${profile.name} checked in at ${formatDateTime(now)} (Sepolia tx ${response.record.txHash.slice(0, 12)}...)`
          : `${profile.name} checked in at ${formatDateTime(now)}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: response.record.txHash ? "Checked In & Anchored On-Chain" : "Checked In",
        description: response.record.txHash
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

      await recordAttendance({
        id: currentRecordId,
        checkOut: now.toISOString(),
        totalBreakTime,
        overtime: overtimeDuration,
        status: "out",
      })

      setStatus("out")
      setCheckOutTime(now)
      setOvertimeStartTime(null)
      setCurrentRecordId(null)

      await createAuditLog({
        eventType: "Attendance Check-Out",
        description: `${profile.name} checked out at ${formatDateTime(now)}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: "Checked Out",
        description: `Successfully checked out at ${formatDateTime(now)}.`,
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
        return <Badge className="bg-green-100 text-green-800">Checked In</Badge>
      case "break":
        return <Badge className="bg-yellow-100 text-yellow-800">On Break</Badge>
      case "overtime":
        return <Badge className="bg-purple-100 text-purple-800">Overtime</Badge>
      default:
        return <Badge className="bg-red-100 text-red-800">Checked Out</Badge>
    }
  }

  return (
    <Card className="border-steel-blue">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-navy">Time Tracking</CardTitle>
            <CardDescription>{currentDateLabel}</CardDescription>
          </div>
          {getStatusBadge()}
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

          {recordHash && (
            <div className="space-y-1.5 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span className="truncate font-mono">SHA-256 Hash: {recordHash}</span>
              </div>
              {recordTxHash && (
                <div className="flex items-center justify-between gap-2 pl-6">
                  <span className="font-medium text-emerald-900">Anchored on Ethereum Sepolia</span>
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
                {busy ? "Recording..." : "Check In"}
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
                ) : status === "overtime" ? (
                  <Button variant="destructive" onClick={() => void handleCheckOut()} disabled={busy}>
                    <LogOut className="mr-2 h-4 w-4" />
                    End OT
                  </Button>
                ) : (
                  <Dialog>
                    <DialogTrigger asChild>
                      <Button variant="destructive" disabled={busy}>
                        <LogOut className="mr-2 h-4 w-4" />
                        Check Out
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Confirm Check Out</DialogTitle>
                        <DialogDescription>
                          Are you sure you want to check out?
                          {elapsedTime >= 28800 && " You've completed your 8-hour shift."}
                        </DialogDescription>
                      </DialogHeader>
                      <DialogFooter className="flex justify-between">
                        <Button
                          variant="outline"
                          onClick={() => void handleStartOvertime()}
                          disabled={busy}
                          className="bg-purple-50 text-purple-700 hover:bg-purple-100"
                        >
                          Start Overtime
                        </Button>
                        <Button variant="destructive" onClick={() => void handleCheckOut()} disabled={busy}>
                          Confirm Check Out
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
