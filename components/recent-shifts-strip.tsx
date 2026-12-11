"use client"

import { ArrowRight, ArrowRightLeft, Briefcase, Building2, Clock, Zap } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import type { AttendanceRecord } from "@/lib/api-client"

interface RecentShiftsStripProps {
  records: AttendanceRecord[]
  onViewFullHistory: () => void
}

function formatTimeShort(iso: string | null): string {
  if (!iso) return "Active"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

function formatDurationHm(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s === 0) return "0m"
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}h ${m.toString().padStart(2, "0")}m` : `${m}m`
}

export function RecentShiftsStrip({ records, onViewFullHistory }: RecentShiftsStripProps) {
  const sevenDaysAgo = new Date()
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)
  sevenDaysAgo.setHours(0, 0, 0, 0)

  const weekRecords = records.filter((r) => {
    const d = new Date(r.date)
    return !Number.isNaN(d.getTime()) && d >= sevenDaysAgo
  })

  const displayRecords = (weekRecords.length > 0 ? weekRecords : records).slice(0, 5)
  const showingThisWeek = weekRecords.length > 0

  return (
    <Card className="border-slate-200 shadow-none">
      <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between gap-3">
        <div>
          <CardTitle className="text-base text-navy">
            {showingThisWeek ? "This Week\u2019s Shifts" : "Recent Shifts"}
          </CardTitle>
          <CardDescription className="text-xs">
            Latest verified clock-ins, net hours worked, and approval status
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onViewFullHistory}
          className="text-xs text-steel-blue border-slate-200 hover:bg-slate-50 shrink-0"
        >
          View Full History
          <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
        </Button>
      </CardHeader>

      <CardContent className="pt-4">
        {displayRecords.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground">
            <Clock className="mx-auto h-6 w-6 text-slate-400 mb-2" />
            No shifts logged yet. Your clock-in and field dispatch records will appear here.
          </div>
        ) : (
          <div className="rounded-md border border-slate-200 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Duty &amp; Site</TableHead>
                  <TableHead>Timeframe</TableHead>
                  <TableHead>Net Worked</TableHead>
                  <TableHead>Break / OT</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayRecords.map((rec) => {
                  const isEmergency = rec.dutyMode === "emergency_callout" || rec.status === "emergency"
                  const isField = rec.dutyMode === "field_work" || rec.status === "field_work"
                  const grossSec = rec.checkOut
                    ? Math.max(0, Math.floor((new Date(rec.checkOut).getTime() - new Date(rec.checkIn).getTime()) / 1000))
                    : 0
                  const netSec = Math.max(0, grossSec - (rec.totalBreakTime || 0))

                  const statusLabel = !rec.checkOut
                    ? "Active"
                    : rec.approvalStatus === "pending"
                      ? "Pending Approval"
                      : rec.approvalStatus === "approved"
                        ? "Approved"
                        : rec.approvalStatus === "rejected"
                          ? "Rejected"
                          : "Completed"

                  const statusTone = !rec.checkOut
                    ? "text-steel-blue"
                    : rec.approvalStatus === "pending"
                      ? "text-amber-700"
                      : rec.approvalStatus === "rejected"
                        ? "text-red-700"
                        : "text-emerald-700"

                  return (
                    <TableRow key={rec.id}>
                      <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap text-navy">
                        {rec.date}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 font-medium text-navy">
                            {isEmergency ? (
                              <Zap className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                            ) : isField ? (
                              <Briefcase className="h-3.5 w-3.5 text-sky-700 shrink-0" />
                            ) : (
                              <Building2 className="h-3.5 w-3.5 text-steel-blue shrink-0" />
                            )}
                            <span>
                              {isEmergency ? "Emergency" : isField ? "Field Work" : "Office"}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span className="font-normal text-slate-600 truncate max-w-[180px]">
                              {rec.checkOutLocation || rec.location || "Avenor Office"}
                            </span>
                          </div>
                          {rec.dutyTimeline && rec.dutyTimeline.length > 1 && (
                            <div className="flex items-center gap-1 text-[11px] text-steel-blue">
                              <ArrowRightLeft className="h-3 w-3 shrink-0" />
                              <span className="truncate max-w-[260px]">
                                {rec.dutyTimeline
                                  .map((evt) =>
                                    evt.mode === "emergency_callout"
                                      ? "Emergency"
                                      : evt.mode === "field_work"
                                        ? "Field"
                                        : "Office",
                                  )
                                  .join(" → ")}
                              </span>
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap text-slate-700">
                        {formatTimeShort(rec.checkIn)} → {formatTimeShort(rec.checkOut)}
                      </TableCell>
                      <TableCell className="font-mono tabular-nums text-xs font-semibold text-navy whitespace-nowrap">
                        {rec.checkOut ? formatDurationHm(netSec) : "In progress"}
                      </TableCell>
                      <TableCell className="font-mono tabular-nums text-xs text-muted-foreground whitespace-nowrap">
                        Brk: {formatDurationHm(rec.totalBreakTime)}
                        {rec.overtime > 0 && (
                          <span className="text-purple-700 font-medium ml-1.5">
                            · OT: {formatDurationHm(rec.overtime)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-xs whitespace-nowrap">
                        <span className={cn("font-semibold", statusTone)}>{statusLabel}</span>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
