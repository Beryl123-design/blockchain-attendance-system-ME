"use client"

import { useEffect, useState } from "react"
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { format, subDays } from "date-fns"
import {
  getAttendanceRecords,
  getLeaveApplications,
  getShiftRosters,
  getUsers,
  type ShiftRosterRecord,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { computeDayAttendanceSummary } from "@/lib/shift-schedule"

export function AttendanceGraph() {
  const { profile } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [data, setData] = useState<
    Array<{ name: string; present: number; absent: number; late: number; offHoliday: number }>
  >([])

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!mounted || !profile) return
    let active = true

    ;(async () => {
      try {
        const [users, attRes, leaveRes, rosters] = await Promise.all([
          getUsers(profile),
          getAttendanceRecords({ allUsers: true }),
          getLeaveApplications({ allUsers: true }),
          getShiftRosters({ allUsers: true }).catch(() => [] as ShiftRosterRecord[]),
        ])
        if (!active) return
        const approvedLeaves = leaveRes.applications.filter((l) => l.status === "approved")
        const buckets = []
        const now = new Date()
        for (let i = 6; i >= 0; i--) {
          const day = subDays(now, i)
          const iso = format(day, "yyyy-MM-dd")
          const summary = computeDayAttendanceSummary({
            users,
            isoDate: iso,
            attendanceRecords: attRes.records,
            approvedLeaves,
            shiftRosters: rosters,
          })
          const dayRecords = attRes.records.filter((r) => r.date === iso)
          const late = dayRecords.filter((r) => {
            const d = new Date(r.checkIn)
            return d.getHours() > 9 || (d.getHours() === 9 && d.getMinutes() > 15)
          }).length
          buckets.push({
            name: summary.holidayName ? `${format(day, "EEE")} (PH)` : format(day, "EEE"),
            present: summary.presentCount,
            late,
            absent: summary.absentCount,
            offHoliday: summary.offDutyCount + summary.publicHolidayOffCount,
          })
        }
        setData(buckets)
      } catch {
        if (active) setData([])
      }
    })()

    return () => {
      active = false
    }
  }, [mounted, profile])

  if (!mounted) {
    return <div className="h-full w-full" />
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="name" />
        <YAxis allowDecimals={false} />
        <Tooltip />
        <Legend />
        <Bar dataKey="present" name="Present" fill="#4ade80" />
        <Bar dataKey="absent" name="Absent" fill="#f87171" />
        <Bar dataKey="late" name="Late" fill="#facc15" />
        <Bar dataKey="offHoliday" name="Off / Holiday" fill="#94a3b8" />
      </BarChart>
    </ResponsiveContainer>
  )
}
