"use client"

import { useState, useEffect, useCallback } from "react"
import { CalendarIcon, Download, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { format } from "date-fns"
import { toast } from "@/components/ui/use-toast"
import { Toaster } from "@/components/ui/toaster"
import { getAttendanceRecords, getUsers, type AppUser, type AttendanceRecord } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { departmentsMatch, normalizeDepartmentName } from "@/lib/departments"

interface AttendanceReportProps {
  lockedDepartment?: string
  allowedUserIds?: string[]
}

export function AttendanceReport({ lockedDepartment, allowedUserIds }: AttendanceReportProps = {}) {
  const { profile } = useAuth()
  const [date, setDate] = useState<Date | undefined>(undefined)
  const [department, setDepartment] = useState<string>(lockedDepartment || "all")
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (lockedDepartment) {
      setDepartment(lockedDepartment)
    }
  }, [lockedDepartment])

  const fetchRecords = useCallback(async () => {
    setLoading(true)
    try {
      const [res, usersList] = await Promise.all([
        getAttendanceRecords({ allUsers: true }),
        getUsers(profile).catch(() => [] as AppUser[]),
      ])
      const userDeptById = new Map<string, string>()
      for (const u of usersList) {
        const dept = normalizeDepartmentName(u.department)
        if (dept) {
          userDeptById.set(u.uid, dept)
          userDeptById.set(u.id, dept)
        }
      }
      const syncedRecords = res.records.map((rec) => {
        const liveDept = userDeptById.get(rec.userId) || normalizeDepartmentName(rec.department) || rec.department
        return liveDept !== rec.department ? { ...rec, department: liveDept } : rec
      })
      setRecords(syncedRecords)
    } catch (error) {
      console.error("Failed to fetch attendance report:", error)
    } finally {
      setLoading(false)
    }
  }, [profile])

  useEffect(() => {
    void fetchRecords()
  }, [fetchRecords])

  const allowedIdSet = allowedUserIds ? new Set(allowedUserIds) : null

  const scopedRecords = records.filter((record) => {
    if (allowedIdSet) {
      return allowedIdSet.has(record.userId)
    }
    if (lockedDepartment) {
      return departmentsMatch(record.department, lockedDepartment)
    }
    return true
  })

  const departments = Array.from(
    new Set(scopedRecords.map((r) => normalizeDepartmentName(r.department) || r.department).filter(Boolean)),
  )

  const filteredData = scopedRecords.filter((record) => {
    if (!lockedDepartment && department !== "all" && !departmentsMatch(record.department, department)) {
      return false
    }
    if (date) {
      const selectedStr = format(date, "yyyy-MM-dd")
      return record.date === selectedStr
    }
    return true
  })

  const formatTime = (iso: string | null) => {
    if (!iso) return "-"
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  }

  const exportAttendanceData = () => {
    let csv = "Name,Department,Date,Check In,Check Out,Status,Integrity Hash\n"
    filteredData.forEach((record) => {
      const statusLabel = record.checkOut ? "Completed" : record.status
      csv += `"${record.userName}","${record.department}","${record.date}","${formatTime(record.checkIn)}","${formatTime(record.checkOut)}","${statusLabel}","${record.blockchainHash || ""}"\n`
    })

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.setAttribute("href", url)
    link.setAttribute("download", `attendance_report_${date ? format(date, "yyyy-MM-dd") : "all"}.csv`)
    link.style.visibility = "hidden"
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)

    toast({
      title: "Report Exported",
      description: `Exported ${filteredData.length} attendance records.`,
    })
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>{lockedDepartment ? `${lockedDepartment} Attendance Report` : "Attendance Report"}</CardTitle>
          <CardDescription>
            {lockedDepartment
              ? `View and export attendance records for ${lockedDepartment} staff`
              : "View and export persisted attendance records"}
          </CardDescription>
        </div>
        <Button variant="outline" size="icon" onClick={() => void fetchRecords()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4 md:flex-row md:items-end">
          <div className="space-y-2">
            <div className="text-sm font-medium">Date</div>
            <div className="flex items-center gap-2">
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-full justify-start text-left font-normal md:w-[220px]",
                      !date && "text-muted-foreground",
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {date ? format(date, "PPP") : <span>All dates</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0">
                  <Calendar mode="single" selected={date} onSelect={setDate} initialFocus />
                </PopoverContent>
              </Popover>
              {date && (
                <Button variant="ghost" size="sm" onClick={() => setDate(undefined)}>
                  Clear
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-2">
            <div className="text-sm font-medium">Department</div>
            {lockedDepartment ? (
              <div className="flex h-10 w-full items-center rounded-md border bg-slate-50 px-3 text-sm font-medium text-navy md:w-[220px]">
                {lockedDepartment}
              </div>
            ) : (
              <Select value={department} onValueChange={setDepartment}>
                <SelectTrigger className="w-full md:w-[220px]">
                  <SelectValue placeholder="Select department" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Departments</SelectItem>
                  {departments.map((dept) => (
                    <SelectItem key={dept} value={dept}>
                      {dept}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <Button className="mt-4 md:mt-0" onClick={exportAttendanceData} disabled={filteredData.length === 0}>
            <Download className="mr-2 h-4 w-4" />
            Export CSV
          </Button>
        </div>
        <div className="mt-6 rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Check In</TableHead>
                <TableHead>Check Out</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    Loading records...
                  </TableCell>
                </TableRow>
              ) : filteredData.length > 0 ? (
                filteredData.map((record) => {
                  const statusLabel = record.checkOut ? "Completed" : record.status
                  return (
                    <TableRow key={record.id}>
                      <TableCell className="font-medium">{record.userName}</TableCell>
                      <TableCell>{record.department}</TableCell>
                      <TableCell>{record.date}</TableCell>
                      <TableCell>{formatTime(record.checkIn)}</TableCell>
                      <TableCell>{formatTime(record.checkOut)}</TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-1 text-xs font-medium capitalize",
                            record.checkOut ? "bg-green-100 text-green-800" : "bg-blue-100 text-blue-800",
                          )}
                        >
                          {statusLabel}
                        </span>
                      </TableCell>
                    </TableRow>
                  )
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    No attendance records found for the selected filters.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
      <Toaster />
    </Card>
  )
}
