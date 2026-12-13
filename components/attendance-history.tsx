"use client"

import { useState, useEffect, useCallback } from "react"
import { format, parseISO } from "date-fns"
import {
  Calendar,
  Clock,
  Coffee,
  AlertCircle,
  RefreshCw,
  ShieldCheck,
  ExternalLink,
  CheckCircle2,
  MapPin,
  Briefcase,
  Zap,
  ArrowRightLeft,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/use-toast"
import {
  getAttendanceRecords,
  verifyAttendanceRecord,
  hasFieldDutySegment,
  type AttendanceRecord,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { getOsmExternalUrl } from "@/lib/osm-geocoder"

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

  const getDutyBadge = (record: AttendanceRecord) => {
    if (record.dutyMode === "emergency_callout" || record.status === "emergency") {
      return (
        <Badge className="bg-amber-100 text-amber-900 border-amber-200 text-[11px]">
          <Zap className="mr-1 h-3 w-3" />
          Emergency Call-Out
        </Badge>
      )
    }
    if (record.dutyMode === "field_work" || record.status === "field_work") {
      return (
        <Badge className="bg-sky-100 text-sky-900 border-sky-200 text-[11px]">
          <Briefcase className="mr-1 h-3 w-3" />
          Field Work
        </Badge>
      )
    }
    return (
      <Badge variant="outline" className="text-[11px]">
        Office
      </Badge>
    )
  }

  const getApprovalBadge = (record: AttendanceRecord) => {
    if (!record.approvalStatus || record.approvalStatus === "not_required") return null
    if (record.approvalStatus === "pending") {
      return <Badge className="bg-amber-50 text-amber-800 border border-amber-300 text-[10px]">Pending Approval</Badge>
    }
    if (record.approvalStatus === "approved") {
      return (
        <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-300 text-[10px]">
          Approved{record.approvedBy ? ` · ${record.approvedBy}` : ""}
        </Badge>
      )
    }
    return (
      <Badge className="bg-red-50 text-red-700 border border-red-300 text-[10px]">
        Rejected{record.approvedBy ? ` · ${record.approvedBy}` : ""}
      </Badge>
    )
  }

  const getStatusBadge = (record: AttendanceRecord) => {
    if (record.checkOut || record.status === "out") {
      return (
        <div className="flex flex-col gap-1">
          <Badge className="bg-green-100 text-green-800 w-fit">Completed</Badge>
          {record.clockOutMethod === "field" && (
            <span className="text-[11px] font-medium text-sky-700">Field Clock-Out</span>
          )}
        </div>
      )
    }
    switch (record.status) {
      case "in":
        return <Badge className="bg-blue-100 text-blue-800">Checked In</Badge>
      case "field_work":
        return <Badge className="bg-sky-100 text-sky-800">Field Work</Badge>
      case "emergency":
        return <Badge className="bg-amber-100 text-amber-900">Emergency Active</Badge>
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
      return <Clock className="mr-2 h-4 w-4 text-green-600 shrink-0" />
    }
    switch (record.status) {
      case "break":
        return <Coffee className="mr-2 h-4 w-4 text-yellow-600 shrink-0" />
      case "overtime":
        return <AlertCircle className="mr-2 h-4 w-4 text-purple-600 shrink-0" />
      case "field_work":
        return <Briefcase className="mr-2 h-4 w-4 text-sky-600 shrink-0" />
      case "emergency":
        return <Zap className="mr-2 h-4 w-4 text-amber-600 shrink-0" />
      default:
        return <Clock className="mr-2 h-4 w-4 text-blue-600 shrink-0" />
    }
  }

  const filteredRecords = attendanceRecords.filter((record) => {
    if (filter === "all") return true
    if (filter === "field") {
      return hasFieldDutySegment(record)
    }
    if (filter === "pending_approval") {
      return record.approvalStatus === "pending"
    }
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
            <CardDescription>Persisted office, field dispatch, and emergency call-out records</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Select value={filter} onValueChange={setFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Filter" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Time</SelectItem>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="week">This Week</SelectItem>
                <SelectItem value="month">This Month</SelectItem>
                <SelectItem value="field">Field &amp; Call-Outs</SelectItem>
                <SelectItem value="pending_approval">Pending Approval</SelectItem>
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
                  <TableHead>Duty &amp; Location</TableHead>
                  <TableHead>Check In</TableHead>
                  <TableHead>Check Out</TableHead>
                  <TableHead>Net Worked</TableHead>
                  <TableHead>Break / OT</TableHead>
                  <TableHead>Integrity</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecords.map((record) => {
                  const grossSeconds = record.checkOut
                    ? Math.max(0, Math.floor((new Date(record.checkOut).getTime() - new Date(record.checkIn).getTime()) / 1000))
                    : 0
                  const netSeconds = Math.max(0, grossSeconds - (record.totalBreakTime || 0))
                  return (
                  <TableRow key={record.id}>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center font-mono tabular-nums text-xs">
                        <Calendar className="mr-2 h-4 w-4 text-muted-foreground" />
                        {record.date}
                      </div>
                    </TableCell>
                    <TableCell className="min-w-[210px]">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {getDutyBadge(record)}
                          {getApprovalBadge(record)}
                        </div>
                        {record.dutyTimeline && record.dutyTimeline.length > 1 && (
                          <div className="flex items-start gap-1 text-[11px] text-steel-blue">
                            <ArrowRightLeft className="h-3 w-3 shrink-0 mt-0.5" />
                            <span>
                              {record.dutyTimeline
                                .map((evt) => {
                                  const label =
                                    evt.mode === "emergency_callout"
                                      ? "Emergency"
                                      : evt.mode === "field_work"
                                        ? "Field"
                                        : "Office"
                                  return `${label} (${formatTime(evt.timestamp)})`
                                })
                                .join(" → ")}
                            </span>
                          </div>
                        )}
                        {(record.location || (record.latitude !== null && record.latitude !== undefined)) && (
                          <div className="flex items-center gap-1 text-xs text-slate-600">
                            <MapPin className="h-3 w-3 text-steel-blue shrink-0" />
                            <span className="truncate max-w-[160px]">{record.location || "Check-In GPS"}</span>
                            {typeof record.latitude === "number" && typeof record.longitude === "number" && (
                              <a
                                href={getOsmExternalUrl(record.latitude, record.longitude)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono text-[10px] text-steel-blue hover:underline inline-flex items-center gap-0.5"
                              >
                                ({record.latitude.toFixed(4)}, {record.longitude.toFixed(4)})
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            )}
                          </div>
                        )}
                        {(record.checkOutLocation ||
                          (typeof record.checkOutLatitude === "number" &&
                            typeof record.checkOutLongitude === "number")) && (
                          <div className="flex items-center gap-1 text-[11px] text-sky-700">
                            <MapPin className="h-3 w-3 shrink-0" />
                            <span>Out: {record.checkOutLocation || "Field"}</span>
                            {typeof record.checkOutLatitude === "number" &&
                              typeof record.checkOutLongitude === "number" && (
                                <a
                                  href={getOsmExternalUrl(record.checkOutLatitude, record.checkOutLongitude)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-mono text-[10px] text-sky-700 hover:underline inline-flex items-center gap-0.5"
                                >
                                  ({record.checkOutLatitude.toFixed(4)}, {record.checkOutLongitude.toFixed(4)})
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                          </div>
                        )}
                        {record.faultNote && (
                          <p className="text-[11px] text-muted-foreground line-clamp-2">{record.faultNote}</p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono tabular-nums text-xs">
                      <div className="flex items-center">
                        <Clock className="mr-2 h-4 w-4 text-green-600" />
                        {formatTime(record.checkIn)}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono tabular-nums text-xs">
                      {record.checkOut ? (
                        <div className="flex items-center">
                          <Clock className="mr-2 h-4 w-4 text-red-600" />
                          {formatTime(record.checkOut)}
                        </div>
                      ) : (
                        "-"
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono tabular-nums text-xs font-semibold text-navy">
                      {record.checkOut ? formatDuration(netSeconds) : "Active"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono tabular-nums text-xs">
                      <div>Break: {formatDuration(record.totalBreakTime)}</div>
                      <div className={record.overtime > 0 ? "text-purple-700 font-medium" : ""}>
                        OT: {formatDuration(record.overtime)}
                        {record.overtime > 0 && record.overtimeStartTime ? (
                          <span className="text-[10px] text-muted-foreground ml-1">
                            (from {formatTime(record.overtimeStartTime)})
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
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
                                title={`Check-In Sepolia Tx: ${record.txHash}`}
                              >
                                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                                In Tx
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
                          {record.checkOutTxHash && (
                            <a
                              href={`https://sepolia.etherscan.io/tx/${record.checkOutTxHash}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-mono text-sky-700 hover:underline"
                              title={`Check-Out Sepolia Tx: ${record.checkOutTxHash}`}
                            >
                              <ShieldCheck className="h-3 w-3 shrink-0" />
                              Out Tx ({record.clockOutMethod === "field" ? "Field" : "Office"})
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          )}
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
                  )
                })}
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
