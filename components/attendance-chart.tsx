"use client"

import { useEffect, useState, useCallback } from "react"
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { format, startOfWeek, subDays } from "date-fns"
import {
  getUsers,
  getAttendanceRecords,
  getLeaveApplications,
  getShiftRosters,
  type AttendanceRecord,
  type LeaveApplication,
  type ShiftRosterRecord,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { computeDayAttendanceSummary } from "@/lib/shift-schedule"

interface DayBucket {
  name: string
  date: string
  dayTag: string
  Present: number
  Absent: number
  Leave: number
  "Off / Holiday": number
  expectedCount: number
}

export function AttendanceChart() {
  const { profile } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [chartData, setChartData] = useState<DayBucket[]>([])
  const [loading, setLoading] = useState(true)

  const loadChartData = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const [users, attRes, leaveRes, rosters] = await Promise.all([
        getUsers(profile),
        getAttendanceRecords({ allUsers: true }),
        getLeaveApplications({ allUsers: true }),
        getShiftRosters({ allUsers: true }).catch(() => [] as ShiftRosterRecord[]),
      ])

      const records: AttendanceRecord[] = attRes.records
      const approvedLeaves: LeaveApplication[] = leaveRes.applications.filter((l) => l.status === "approved")

      const buckets: DayBucket[] = []
      const today = new Date()
      for (let i = 6; i >= 0; i--) {
        const day = subDays(today, i)
        const isoDate = format(day, "yyyy-MM-dd")
        const summary = computeDayAttendanceSummary({
          users,
          isoDate,
          attendanceRecords: records,
          approvedLeaves,
          shiftRosters: rosters,
        })

        const baseLabel = format(day, "EEE dd")
        const label = summary.holidayName ? `${baseLabel} (PH)` : baseLabel
        const dayTag = summary.holidayName
          ? `Ghana Public Holiday — ${summary.holidayName}`
          : summary.isWeekend
            ? "Weekend (Office staff off-duty; rostered field shifts tracked)"
            : "Standard Working Day"

        buckets.push({
          name: label,
          date: isoDate,
          dayTag,
          Present: summary.presentCount,
          Absent: summary.absentCount,
          Leave: summary.leaveCount,
          "Off / Holiday": summary.offDutyCount + summary.publicHolidayOffCount,
          expectedCount: summary.expectedCount,
        })
      }

      setChartData(buckets)
    } catch (error) {
      console.error("Error loading attendance chart:", error)
      setChartData([])
    } finally {
      setLoading(false)
    }
  }, [profile])

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (mounted) {
      void loadChartData()
    }
  }, [mounted, loadChartData])

  if (!mounted || loading) {
    return (
      <div className="h-[320px] w-full flex items-center justify-center text-sm text-muted-foreground">
        Loading roster-aware attendance trends...
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Last 7 days (week starting {format(startOfWeek(new Date(), { weekStartsOn: 1 }), "MMM d, yyyy")})
        </span>
        <span>
          Roster-aware: weekends &amp; Ghana PH count Mon–Fri office staff as Off / Holiday
        </span>
      </div>
      <ResponsiveContainer width="100%" height={320}>
        <BarChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="name" tick={{ fontSize: 12 }} />
          <YAxis allowDecimals={false} />
          <Tooltip
            labelFormatter={(label, payload) => {
              const row = payload?.[0]?.payload as DayBucket | undefined
              return row ? `${label} · ${row.dayTag}` : String(label)
            }}
          />
          <Legend />
          <Bar dataKey="Present" fill="#16a34a" radius={[2, 2, 0, 0]} />
          <Bar dataKey="Absent" fill="#dc2626" radius={[2, 2, 0, 0]} />
          <Bar dataKey="Leave" fill="#ca8a04" radius={[2, 2, 0, 0]} />
          <Bar dataKey="Off / Holiday" fill="#94a3b8" radius={[2, 2, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
