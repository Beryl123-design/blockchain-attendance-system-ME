"use client"

import { useState, useEffect, useCallback } from "react"
import { format, parseISO } from "date-fns"
import { Calendar, Clock, Coffee, AlertCircle, RefreshCw, ShieldCheck, ExternalLink, CheckCircle2 } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/use-toast"
import { getAttendanceRecords, verifyAttendanceRecord, type AttendanceRecord } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

export function AttendanceHistory() {
  const { profile } = useAuth()
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([])
  const [filter, setFilter] = useState("all")
  const [loading, setLoading] = useState(true)
  const [verifyingId, setVerifyingId] = useState<string | null>(null)
  const [verifiedMap, setVerifiedMap] = useState<Record<string, { verified: boolean; anchoredOnChain: boolean }>>({})

  const loadRecords = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const res = await getAttendanceRecords({ userId: profile.uid })
      setAttendanceRecords(res.records)
    } catch (error) {
      console.error("Failed to load attendance history:", error)
    } finally {
      setLoading(false)
    }
  }, [profile])

  useEffect(() => {
    void loadRecords()
  }, [loadRecords])

  const handleVerifyRecord = async (recordId: string) => {
    setVerifyingId(recordId)
    try {
      const result = await verifyAttendanceRecord(recordId)
      setVerifiedMap((prev) => ({
        ...prev,
        [recordId]: { verified: result.verified, anchoredOnChain: Boolean(result.anchoredOnChain) },
      }))
      toast({
        title: result.anchoredOnChain
          ? "Verified on Ethereum Sepolia"
          : result.verified
            ? "SHA-256 Hash Verified"
            : "Verification Mismatch",
        description: result.anchoredOnChain
          ? `Hash confirmed on AttendanceRegistry smart contract${result.anchoredAt ? ` (${new Date(result.anchoredAt).toLocaleString()})` : ""}.`
          : result.verified
            ? "Record matches its stored SHA-256 cryptographic hash."
            : "Record hash did not match expected integrity fingerprint.",
        variant: result.verified ? "default" : "destructive",
      })
    } catch (error) {
      toast({
        title: "Verification Failed",
        description: error instanceof Error ? error.message : "Could not verify attendance record.",
        variant: "destructive",
      })
    } finally {
      setVerifyingId(null)
    }
  }

  const formatDuration = (seconds: number): string => {
    if (!seconds) return "-"
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return `${hours}h ${minutes}m`
  }

  const formatTime = (isoString: string | null): string => {
    if (!isoString) return "-"
    try {
      return format(parseISO(isoString), "h:mm:ss a")
    } catch {
      return "-"
    }
  }

  const getStatusBadge = (record: AttendanceRecord) => {
    if (record.checkOut || record.status === "out") {
      return <Badge className="bg-green-100 text-green-800">Completed</Badge>
    }
    switch (record.status) {
      case "in":
        return <Badge className="bg-blue-100 text-blue-800">Checked In</Badge>
      case "break":
        return <Badge className="bg-yellow-100 text-yellow-800">On Break</Badge>
      case "overtime":
        return <Badge className="bg-purple-100 text-purple-800">Overtime</Badge>
      default:
        return <Badge className="bg-gray-100 text-gray-800 capitalize">{record.status}</Badge>
    }
  }

  const getStatusIcon = (record: AttendanceRecord) => {
    if (record.checkOut || record.status === "out") {
      return <Clock className="mr-2 h-4 w-4 text-green-600" />
    }
    switch (record.status) {
      case "break":
        return <Coffee className="mr-2 h-4 w-4 text-yellow-600" />
      case "overtime":
        return <AlertCircle className="mr-2 h-4 w-4 text-purple-600" />
      default:
        return <Clock className="mr-2 h-4 w-4 text-blue-600" />
    }
  }

  const filteredRecords = attendanceRecords.filter((record) => {
    if (filter === "all") return true
    if (filter === "today") {
      return record.date === new Date().toISOString().split("T")[0]
    }
    if (filter === "week") {
      const oneWeekAgo = new Date()
      oneWeekAgo.setDate(oneWeekAgo.getDate() - 7)
      return new Date(record.date) >= oneWeekAgo
    }
    if (filter === "month") {
      const oneMonthAgo = new Date()
      oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1)
      return new Date(record.date) >= oneMonthAgo
    }
    return true
  })

  return (
    <Card className="border-steel-blue">
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle className="text-navy">My Attendance</CardTitle>
            <CardDescription>Track your persisted attendance history</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Select value={filter} onValueChange={setFilter}>
              <SelectTrigger className="w-[150px]">
                <SelectValue placeholder="Filter" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Time</SelectItem>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="week">This Week</SelectItem>
                <SelectItem value="month">This Month</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" size="icon" onClick={() => void loadRecords()} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex h-[180px] items-center justify-center text-muted-foreground">Loading attendance records...</div>
        ) : filteredRecords.length > 0 ? (
          <div className="rounded-md border border-steel-blue/30 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Check In</TableHead>
                  <TableHead>Check Out</TableHead>
                  <TableHead>Break Time</TableHead>
                  <TableHead>Overtime</TableHead>
                  <TableHead>Integrity</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecords.map((record) => (
                  <TableRow key={record.id}>
                    <TableCell>
                      <div className="flex items-center">
                        <Calendar className="mr-2 h-4 w-4 text-muted-foreground" />
                        {record.date}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center">
                        <Clock className="mr-2 h-4 w-4 text-green-600" />
                        {formatTime(record.checkIn)}
                      </div>
                    </TableCell>
                    <TableCell>
                      {record.checkOut ? (
                        <div className="flex items-center">
                          <Clock className="mr-2 h-4 w-4 text-red-600" />
                          {formatTime(record.checkOut)}
                        </div>
                      ) : (
                        "-"
                      )}
                    </TableCell>
                    <TableCell>{formatDuration(record.totalBreakTime)}</TableCell>
                    <TableCell>{formatDuration(record.overtime)}</TableCell>
                    <TableCell>
                      {record.blockchainHash ? (
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            {record.txHash ? (
                              <a
                                href={`https://sepolia.etherscan.io/tx/${record.txHash}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-mono text-emerald-700 hover:underline"
                                title={`Sepolia Tx: ${record.txHash}`}
                              >
                                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                                Sepolia Tx
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 text-xs font-mono text-emerald-700"
                                title={record.blockchainHash}
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                {record.blockchainHash.slice(0, 10)}...
                              </span>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[11px] text-steel-blue"
                              disabled={verifyingId === record.id}
                              onClick={() => void handleVerifyRecord(record.id)}
                            >
                              {verifyingId === record.id ? "Checking..." : "Verify"}
                            </Button>
                          </div>
                          {verifiedMap[record.id] && (
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] ${
                                verifiedMap[record.id].verified ? "text-emerald-700" : "text-red-600"
                              }`}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              {verifiedMap[record.id].anchoredOnChain
                                ? "On-chain match"
                                : verifiedMap[record.id].verified
                                  ? "Hash match"
                                  : "Mismatch"}
                            </span>
                          )}
                        </div>
                      ) : (
                        "-"
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center">
                        {getStatusIcon(record)}
                        {getStatusBadge(record)}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <div className="flex h-[200px] items-center justify-center rounded-md border border-dashed border-steel-blue/30">
            <div className="text-center">
              <Clock className="mx-auto h-10 w-10 text-muted-foreground" />
              <h3 className="mt-2 text-lg font-medium text-navy">No attendance records</h3>
              <p className="text-sm text-muted-foreground">
                Your attendance history will appear here once you check in.
              </p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
