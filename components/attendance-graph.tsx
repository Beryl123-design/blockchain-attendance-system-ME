"use client"

import { useEffect, useState } from "react"
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { format, subDays } from "date-fns"
import { getAttendanceRecords, getUsers } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

export function AttendanceGraph() {
  const { profile } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [data, setData] = useState<Array<{ name: string; present: number; absent: number; late: number }>>([])

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!mounted || !profile) return
    let active = true

    ;(async () => {
      try {
        const [users, attRes] = await Promise.all([
          getUsers(profile),
          getAttendanceRecords({ allUsers: true }),
        ])
        if (!active) return
        const total = users.length
        const buckets = []
        const now = new Date()
        for (let i = 6; i >= 0; i--) {
          const day = subDays(now, i)
          const iso = format(day, "yyyy-MM-dd")
          const dayRecords = attRes.records.filter((r) => r.date === iso)
          const present = new Set(dayRecords.map((r) => r.userId)).size
          const late = dayRecords.filter((r) => {
            const d = new Date(r.checkIn)
            return d.getHours() > 9 || (d.getHours() === 9 && d.getMinutes() > 15)
          }).length
          buckets.push({
            name: format(day, "EEE"),
            present,
            late,
            absent: Math.max(0, total - present),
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
      </BarChart>
    </ResponsiveContainer>
  )
}
