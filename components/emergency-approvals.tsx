"use client"

import { useState, useEffect, useCallback } from "react"
import { Zap, MapPin, Clock, CheckCircle2, XCircle, RefreshCw, ExternalLink, ShieldCheck } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/use-toast"
import {
  getAttendanceRecords,
  reviewEmergencyCallout,
  createAuditLog,
  type AttendanceRecord,
} from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

interface EmergencyApprovalsProps {
  departmentFilter?: string
  onReviewed?: () => void
}

export function EmergencyApprovals({ departmentFilter, onReviewed }: EmergencyApprovalsProps) {
  const { profile } = useAuth()
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [filter, setFilter] = useState<"pending" | "all" | "approved" | "rejected">("pending")
  const [comments, setComments] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [submittingId, setSubmittingId] = useState<string | null>(null)

  const loadCallouts = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const res = await getAttendanceRecords({ allUsers: true })
      const emergencyRecords = res.records.filter((r) => {
        const isEmergency = r.dutyMode === "emergency_callout" || r.status === "emergency"
        if (!isEmergency) return false
        if (
          departmentFilter &&
          profile.role === "supervisor" &&
          r.department.toLowerCase() !== departmentFilter.toLowerCase()
        ) {
          return false
        }
        return true
      })
      setRecords(emergencyRecords)
    } catch (error) {
      console.error("Failed to load emergency call-outs:", error)
      toast({
        title: "Sync Error",
        description: "Could not load emergency call-out records.",
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }, [profile, departmentFilter])

  useEffect(() => {
    void loadCallouts()
  }, [loadCallouts])

  const handleReview = async (record: AttendanceRecord, decision: "approved" | "rejected") => {
    if (!profile) return
    setSubmittingId(record.id)
    try {
      const comment = (comments[record.id] || "").trim()
      await reviewEmergencyCallout(record.id, decision, comment, profile.name)
      await createAuditLog({
        eventType: "Emergency Call-Out Review",
        description: `${profile.name} ${decision} emergency call-out for ${record.userName} (${record.date})${comment ? `: ${comment}` : ""}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: decision === "approved" ? "Emergency Call-Out Approved" : "Emergency Call-Out Rejected",
        description: `${record.userName}'s call-out on ${record.date} has been marked ${decision}.`,
      })
      await loadCallouts()
      onReviewed?.()
    } catch (error) {
      toast({
        title: "Review Failed",
        description: error instanceof Error ? error.message : "Could not save review decision.",
        variant: "destructive",
      })
    } finally {
      setSubmittingId(null)
    }
  }

  const pendingCount = records.filter((r) => r.approvalStatus === "pending").length
  const filteredRecords = records.filter((r) => {
    if (filter === "all") return true
    return r.approvalStatus === filter
  })

  return (
    <Card className="border-steel-blue">
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-navy">
              <Zap className="h-5 w-5 text-amber-600" />
              Emergency Call-Out Approvals
              {pendingCount > 0 && (
                <Badge className="bg-amber-100 text-amber-900 border border-amber-300">
                  {pendingCount} Pending
                </Badge>
              )}
            </CardTitle>
            <CardDescription>
              Review and approve after-hours or daytime outage dispatch shifts logged by field crews
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Select
              value={filter}
              onValueChange={(v) => setFilter(v as "pending" | "all" | "approved" | "rejected")}
            >
              <SelectTrigger className="w-[160px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pending">Pending Review</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="rejected">Rejected</SelectItem>
                <SelectItem value="all">All Call-Outs</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" size="icon" onClick={() => void loadCallouts()} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="py-12 text-center text-sm text-muted-foreground">Loading emergency call-out records...</div>
        ) : filteredRecords.length === 0 ? (
          <div className="rounded-md border border-dashed border-slate-300 py-12 text-center">
            <Zap className="mx-auto h-9 w-9 text-muted-foreground/60" />
            <p className="mt-2 text-sm font-medium text-navy">No emergency call-outs in this view</p>
            <p className="text-xs text-muted-foreground mt-1">
              {filter === "pending"
                ? "All submitted emergency call-outs have been reviewed."
                : "Emergency dispatch logs will appear here when staff clock in under Emergency Call-Out mode."}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredRecords.map((record) => {
              const isPending = record.approvalStatus === "pending"
              return (
                <div
                  key={record.id}
                  className="rounded-lg border border-slate-200 bg-white p-4 space-y-3 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-navy">{record.userName}</span>
                        <Badge variant="outline" className="text-xs">
                          {record.department}
                        </Badge>
                        {record.clockOutMethod === "field" && (
                          <Badge className="bg-sky-100 text-sky-900 text-[11px]">Field Clock-Out</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">{record.userEmail}</p>
                    </div>
                    <div>
                      {record.approvalStatus === "pending" && (
                        <Badge className="bg-amber-100 text-amber-900 border border-amber-300">Pending Approval</Badge>
                      )}
                      {record.approvalStatus === "approved" && (
                        <Badge className="bg-emerald-100 text-emerald-900 border border-emerald-300">Approved</Badge>
                      )}
                      {record.approvalStatus === "rejected" && (
                        <Badge className="bg-red-100 text-red-800 border border-red-300">Rejected</Badge>
                      )}
                      {(!record.approvalStatus || record.approvalStatus === "not_required") && (
                        <Badge variant="outline">Auto-Cleared</Badge>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-slate-50 rounded-md p-3">
                    <div className="space-y-1">
                      <span className="font-medium text-slate-500 flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" /> Shift Window ({record.date})
                      </span>
                      <p className="text-navy font-medium">
                        In: {new Date(record.checkIn).toLocaleTimeString()}
                        {" · "}
                        Out: {record.checkOut ? new Date(record.checkOut).toLocaleTimeString() : "Active"}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <span className="font-medium text-slate-500 flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" /> Dispatch &amp; GPS
                      </span>
                      <p className="text-navy">
                        {record.location || "Field Site"}
                        {typeof record.latitude === "number" && typeof record.longitude === "number" && (
                          <span className="font-mono text-[11px] text-slate-600 ml-1">
                            ({record.latitude.toFixed(4)}, {record.longitude.toFixed(4)})
                          </span>
                        )}
                      </p>
                      {(record.checkOutLocation ||
                        (typeof record.checkOutLatitude === "number" &&
                          typeof record.checkOutLongitude === "number")) && (
                        <p className="text-sky-700">
                          Out: {record.checkOutLocation || "Field"}
                          {typeof record.checkOutLatitude === "number" &&
                            typeof record.checkOutLongitude === "number" && (
                              <span className="font-mono text-[11px] ml-1">
                                ({record.checkOutLatitude.toFixed(4)}, {record.checkOutLongitude.toFixed(4)})
                              </span>
                            )}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="font-medium text-slate-500 flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5" /> On-Chain Proof
                      </span>
                      <div className="flex flex-wrap gap-3">
                        {record.txHash ? (
                          <a
                            href={`https://sepolia.etherscan.io/tx/${record.txHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-emerald-700 hover:underline"
                          >
                            Check-In Tx <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-muted-foreground">SHA-256 Hashed</span>
                        )}
                        {record.checkOutTxHash && (
                          <a
                            href={`https://sepolia.etherscan.io/tx/${record.checkOutTxHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-sky-700 hover:underline"
                          >
                            Clock-Out Tx <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  {record.faultNote && (
                    <p className="text-xs text-slate-700">
                      <span className="font-semibold">Dispatch Note:</span> {record.faultNote}
                    </p>
                  )}

                  {record.approvedBy && !isPending && (
                    <p className="text-xs text-muted-foreground">
                      Reviewed by <span className="font-medium text-navy">{record.approvedBy}</span>
                      {record.approvalComment ? ` — "${record.approvalComment}"` : ""}
                    </p>
                  )}

                  {(isPending || record.approvalStatus === "not_required") && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                      <Input
                        placeholder="Optional supervisor verification note (e.g., Feeder 4 outage confirmed)..."
                        value={comments[record.id] || ""}
                        onChange={(e) => setComments((prev) => ({ ...prev, [record.id]: e.target.value }))}
                        className="h-9 text-xs flex-1"
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white"
                          disabled={submittingId === record.id}
                          onClick={() => void handleReview(record, "approved")}
                        >
                          <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-red-300 text-red-700 hover:bg-red-50"
                          disabled={submittingId === record.id}
                          onClick={() => void handleReview(record, "rejected")}
                        >
                          <XCircle className="mr-1.5 h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
