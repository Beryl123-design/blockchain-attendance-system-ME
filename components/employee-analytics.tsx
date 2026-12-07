"use client"

import { useState, useEffect } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts"
import { Clock, Calendar, TrendingUp } from "lucide-react"
import { getAttendanceRecords, type AttendanceRecord } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

export function EmployeeAnalytics() {
  const { profile } = useAuth()
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([])

  useEffect(() => {
    if (!profile) return
    void getAttendanceRecords({ userId: profile.uid })
      .then((res) => setAttendanceRecords(res.records))
      .catch((error) => console.error("Failed to fetch employee analytics:", error))
  }, [profile])

  const completedRecords = attendanceRecords.filter((r) => Boolean(r.checkOut) || r.status === "out")

  const totalWorkSeconds = completedRecords.reduce((sum, record) => {
    if (!record.checkIn || !record.checkOut) return sum
    const diff = (new Date(record.checkOut).getTime() - new Date(record.checkIn).getTime()) / 1000
    return sum + Math.max(0, diff - (record.totalBreakTime || 0))
  }, 0)

  const totalBreakSeconds = completedRecords.reduce((sum, record) => sum + (record.totalBreakTime || 0), 0)
  const overtimeDays = attendanceRecords.filter((r) => r.overtime > 0).length

  const metrics = {
    totalDays: attendanceRecords.length,
    avgWorkHours: completedRecords.length
      ? Math.round((totalWorkSeconds / completedRecords.length / 3600) * 10) / 10
      : 0,
    avgBreakTime: completedRecords.length ? Math.round(totalBreakSeconds / completedRecords.length / 60) : 0,
    overtimeDays,
  }

  const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
  const weeklyMap = new Map<string, { day: string; workHours: number; breakTime: number }>()
  for (const label of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
    weeklyMap.set(label, { day: label, workHours: 0, breakTime: 0 })
  }

  attendanceRecords.slice(0, 7).forEach((rec) => {
    const d = new Date(rec.date + "T00:00:00")
    const dayKey = dayLabels[d.getDay()] || "Mon"
    const entry = weeklyMap.get(dayKey)
    if (!entry) return
    if (rec.checkIn && rec.checkOut) {
      const hrs = Math.max(
        0,
        (new Date(rec.checkOut).getTime() - new Date(rec.checkIn).getTime()) / 3600000 - (rec.totalBreakTime || 0) / 3600,
      )
      entry.workHours = Math.round((entry.workHours + hrs) * 10) / 10
    }
    entry.breakTime += Math.round((rec.totalBreakTime || 0) / 60)
  })
  const weeklyData = Array.from(weeklyMap.values())

  const monthlyData = [1, 2, 3, 4].map((weekNum) => {
    const matching = attendanceRecords.filter((r) => {
      const dayOfMonth = Number(r.date.split("-")[2] || 1)
      return Math.ceil(dayOfMonth / 7) === weekNum
    })
    return {
      week: `Week ${weekNum}`,
      onTime: matching.filter((r) => r.status !== "late" && r.status !== "absent").length,
      late: matching.filter((r) => r.status === "late").length,
      absent: matching.filter((r) => r.status === "absent").length,
    }
  })

  return (
    <Card className="border-steel-blue">
      <CardHeader>
        <CardTitle className="text-navy">My Attendance Analytics</CardTitle>
        <CardDescription>Personal attendance patterns computed from your saved records</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-4 md:grid-cols-4">
          <div className="rounded-lg border border-steel-blue/30 p-4">
            <div className="flex items-center">
              <Calendar className="mr-2 h-5 w-5 text-steel-blue" />
              <h3 className="font-medium text-navy">Total Days</h3>
            </div>
            <p className="mt-2 text-2xl font-bold text-navy">{metrics.totalDays}</p>
            <p className="text-xs text-muted-foreground">Days recorded</p>
          </div>

          <div className="rounded-lg border border-steel-blue/30 p-4">
            <div className="flex items-center">
              <Clock className="mr-2 h-5 w-5 text-steel-blue" />
              <h3 className="font-medium text-navy">Avg. Work Hours</h3>
            </div>
            <p className="mt-2 text-2xl font-bold text-navy">{metrics.avgWorkHours}h</p>
            <p className="text-xs text-muted-foreground">Per completed shift</p>
          </div>

          <div className="rounded-lg border border-steel-blue/30 p-4">
            <div className="flex items-center">
              <Clock className="mr-2 h-5 w-5 text-steel-blue" />
              <h3 className="font-medium text-navy">Avg. Break Time</h3>
            </div>
            <p className="mt-2 text-2xl font-bold text-navy">{metrics.avgBreakTime} min</p>
            <p className="text-xs text-muted-foreground">Per completed shift</p>
          </div>

          <div className="rounded-lg border border-steel-blue/30 p-4">
            <div className="flex items-center">
              <TrendingUp className="mr-2 h-5 w-5 text-steel-blue" />
              <h3 className="font-medium text-navy">Overtime Days</h3>
            </div>
            <p className="mt-2 text-2xl font-bold text-navy">{metrics.overtimeDays}</p>
            <p className="text-xs text-muted-foreground">Total days with overtime</p>
          </div>
        </div>

        <Tabs defaultValue="weekly" className="space-y-4">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="weekly" className="data-[state=active]:bg-steel-blue data-[state=active]:text-white">
              Weekly Analysis
            </TabsTrigger>
            <TabsTrigger value="monthly" className="data-[state=active]:bg-steel-blue data-[state=active]:text-white">
              Monthly Overview
            </TabsTrigger>
          </TabsList>

          <TabsContent value="weekly">
            <Card className="border-steel-blue">
              <CardHeader>
                <CardTitle className="text-navy">Weekly Work Pattern</CardTitle>
                <CardDescription>Work hours and break time from your recorded shifts</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={weeklyData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="day" />
                    <YAxis yAxisId="left" orientation="left" stroke="#4682B4" />
                    <YAxis yAxisId="right" orientation="right" stroke="#FFA500" />
                    <Tooltip />
                    <Legend />
                    <Bar yAxisId="left" dataKey="workHours" name="Work Hours" fill="#4682B4" />
                    <Bar yAxisId="right" dataKey="breakTime" name="Break Time (min)" fill="#FFA500" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="monthly">
            <Card className="border-steel-blue">
              <CardHeader>
                <CardTitle className="text-navy">Monthly Attendance</CardTitle>
                <CardDescription>Attendance breakdown across weeks of the month</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={monthlyData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="week" />
                    <YAxis />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="onTime" name="Present" stroke="#4682B4" strokeWidth={2} />
                    <Line type="monotone" dataKey="late" name="Late" stroke="#FFA500" strokeWidth={2} />
                    <Line type="monotone" dataKey="absent" name="Absent" stroke="#DC3545" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  )
}
