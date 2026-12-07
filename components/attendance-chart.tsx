"use client"

import { useEffect, useState, useCallback } from "react"
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { format, startOfWeek, subDays } from "date-fns"
import {
  getUsers,
  getAttendanceRecords,
  getLeaveApplications,
  type AppUser,
  type AttendanceRecord,
  type LeaveApplication,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

interface DayBucket {
  name: string
  date: string
  Present: number
  Absent: number
  Leave: number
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
      const [users, attRes, leaveRes] = await Promise.all([
        getUsers(profile),
        getAttendanceRecords({ allUsers: true }),
        getLeaveApplications({ allUsers: true }),
      ])

      const totalStaff = users.length
      const records: AttendanceRecord[] = attRes.records
      const approvedLeaves: LeaveApplication[] = leaveRes.applications.filter((l) => l.status === "approved")

      // Build last 7 days bucketed attendance counts
      const buckets: DayBucket[] = []
      const today = new Date()
      for (let i = 6; i >= 0; i--) {
        const day = subDays(today, i)
        const isoDate = format(day, "yyyy-MM-dd")
        const presentSet = new Set(records.filter((r) => r.date === isoDate).map((r) => r.userId))
        const leaveSet = new Set(
          approvedLeaves.filter((l) => l.startDate <= isoDate && l.endDate >= isoDate).map((l) => l.userId),
        )
        const presentCount = presentSet.size
        const leaveCount = leaveSet.size
        const absentCount = Math.max(0, totalStaff - presentCount - leaveCount)

        buckets.push({
          name: format(day, "EEE dd"),
          date: isoDate,
          Present: presentCount,
          Leave: leaveCount,
          Absent: absentCount,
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
      loadChartData()
    }
  }, [mounted, loadChartData])

  if (!mounted || loading) {
    return (
      <div className="h-[320px] w-full flex items-center justify-center text-sm text-muted-foreground">
        Loading live attendance trends...
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="text-xs text-muted-foreground">
        Last 7 days (week starting {format(startOfWeek(new Date(), { weekStartsOn: 1 }), "MMM d, yyyy")})
      </div>
      <ResponsiveContainer width="100%" height={320}>
        <BarChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="name" />
          <YAxis allowDecimals={false} />
          <Tooltip />
          <Legend />
          <Bar dataKey="Present" fill="#16a34a" />
          <Bar dataKey="Absent" fill="#dc2626" />
          <Bar dataKey="Leave" fill="#ca8a04" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
