"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import {
  HardHat,
  Plus,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Search,
  MapPin,
  Link2,
  Wrench,
  Loader2,
  ClipboardCheck,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { toast } from "@/components/ui/use-toast"
import { cn } from "@/lib/utils"
import { useAuth } from "@/components/auth-provider"
import {
  getSafetyChecklists,
  createSafetyChecklist,
  reviewSafetyChecklist,
  getAttendanceRecords,
  getWorkOrders,
  createAuditLog,
  type SafetyChecklistRecord,
  type SafetyChecklistStatus,
  type AttendanceRecord,
  type WorkOrderRecord,
} from "@/lib/api-client"
import { departmentsMatch, normalizeDepartmentName } from "@/lib/departments"

interface SafetyChecklistsPanelProps {
  mode: "staff" | "department" | "hse" | "admin"
  department?: string
  onChanged?: () => void
}

const STANDARD_PPE_ITEMS = [
  "Hard Hat / Safety Helmet",
  "HV Insulated Gloves",
  "Arc-Flash / Hi-Vis Vest",
  "Dielectric Safety Boots",
  "Voltage Detector & Lockout Kit",
  "Eye & Face Protection",
  "Fall Arrest Harness / Climbers",
  "First-Aid & Fire Extinguisher Ready",
] as const

const STATUS_META: Record<SafetyChecklistStatus, { label: string; badgeClass: string }> = {
  submitted: { label: "Submitted", badgeClass: "bg-sky-100 text-sky-900 border-sky-200" },
  cleared: { label: "HSE Cleared", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  action_required: { label: "Action / Follow-Up", badgeClass: "bg-amber-100 text-amber-900 border-amber-200" },
  closed: { label: "Incident Closed", badgeClass: "bg-slate-200 text-slate-800 border-slate-300" },
}

export function SafetyChecklistsPanel({ mode, department, onChanged }: SafetyChecklistsPanelProps) {
  const { profile } = useAuth()
  const [checklists, setChecklists] = useState<SafetyChecklistRecord[]>([])
  const [recentShifts, setRecentShifts] = useState<AttendanceRecord[]>([])
  const [myWorkOrders, setMyWorkOrders] = useState<WorkOrderRecord[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [searchQuery, setSearchQuery] = useState("")

  // Submit Pre-Shift Safety Checklist dialog
  const [submitOpen, setSubmitOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [shiftDate, setShiftDate] = useState(() => new Date().toISOString().split("T")[0])
  const [workLocation, setWorkLocation] = useState("")
  const [linkedAttendanceId, setLinkedAttendanceId] = useState("none")
  const [linkedWorkOrderId, setLinkedWorkOrderId] = useState("none")
  const [selectedPpe, setSelectedPpe] = useState<string[]>([
    "Hard Hat / Safety Helmet",
    "HV Insulated Gloves",
    "Arc-Flash / Hi-Vis Vest",
    "Dielectric Safety Boots",
  ])
  const [hazardAssessment, setHazardAssessment] = useState("")
  const [incidentFlag, setIncidentFlag] = useState(false)
  const [incidentSummary, setIncidentSummary] = useState("")

  // HSE Review / Incident Follow-Up dialog
  const [reviewTarget, setReviewTarget] = useState<SafetyChecklistRecord | null>(null)
  const [reviewDecision, setReviewDecision] = useState<"cleared" | "action_required" | "closed">("cleared")
  const [followUpNotes, setFollowUpNotes] = useState("")
  const [isReviewing, setIsReviewing] = useState(false)

  const canReview = mode === "hse" || mode === "admin"
  const canSubmit = mode === "staff" || mode === "department" || mode === "hse" || mode === "admin"
  const loadAll = mode !== "staff"
  const deptScope = useMemo(
    () => (mode === "department" ? normalizeDepartmentName(department || profile?.department) : ""),
    [mode, department, profile?.department],
  )

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsLoading(true)
    try {
      const [rows, attRes, orders] = await Promise.all([
        getSafetyChecklists({ allUsers: loadAll, userId: profile.uid }),
        getAttendanceRecords({ userId: profile.uid }).catch(() => ({ records: [] as AttendanceRecord[] })),
        getWorkOrders({ allUsers: false, assignedToId: profile.uid }).catch(() => [] as WorkOrderRecord[]),
      ])

      const scoped = deptScope
        ? rows.filter((r) => departmentsMatch(r.department, deptScope) || r.userId === profile.uid)
        : rows

      setChecklists(scoped)
      setRecentShifts(attRes.records.slice(0, 12))
      setMyWorkOrders(orders.slice(0, 15))
    } catch (error) {
      toast({
        title: "Failed to Load Safety Checklists",
        description: error instanceof Error ? error.message : "Unable to load HSE checklists.",
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }, [profile, loadAll, deptScope])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const counts = useMemo(() => {
    const submitted = checklists.filter((c) => c.status === "submitted").length
    const actionRequired = checklists.filter((c) => c.status === "action_required" || c.incidentFlag).length
    const cleared = checklists.filter((c) => c.status === "cleared" || c.status === "closed").length
    const fullPpe = checklists.filter((c) => c.allPpeVerified).length
    return { total: checklists.length, submitted, actionRequired, cleared, fullPpe }
  }, [checklists])

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return checklists.filter((c) => {
      if (statusFilter === "incidents" && !c.incidentFlag) return false
      if (statusFilter !== "all" && statusFilter !== "incidents" && c.status !== statusFilter) return false
      if (!q) return true
      return (
        c.checklistNumber.toLowerCase().includes(q) ||
        c.userName.toLowerCase().includes(q) ||
        c.department.toLowerCase().includes(q) ||
        c.workLocation.toLowerCase().includes(q) ||
        c.hazardAssessment.toLowerCase().includes(q)
      )
    })
  }, [checklists, statusFilter, searchQuery])

  const togglePpeItem = (item: string) => {
    setSelectedPpe((prev) => (prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]))
  }

  const handleOpenSubmit = () => {
    setShiftDate(new Date().toISOString().split("T")[0])
    const activeShift = recentShifts.find((s) => !s.checkOut && s.status !== "out")
    setLinkedAttendanceId(activeShift?.id || "none")
    setWorkLocation(activeShift?.location || "")
    const openWo = myWorkOrders.find((w) => w.status !== "completed" && w.status !== "cancelled")
    setLinkedWorkOrderId(openWo?.id || "none")
    setSelectedPpe([
      "Hard Hat / Safety Helmet",
      "HV Insulated Gloves",
      "Arc-Flash / Hi-Vis Vest",
      "Dielectric Safety Boots",
    ])
    setHazardAssessment("")
    setIncidentFlag(false)
    setIncidentSummary("")
    setSubmitOpen(true)
  }

  const handleCreateChecklist = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile) return
    if (!workLocation.trim() || hazardAssessment.trim().length < 3) {
      toast({
        title: "Missing Safety Details",
        description: "Provide the site location and pre-shift hazard check notes.",
        variant: "destructive",
      })
      return
    }
    if (incidentFlag && !incidentSummary.trim()) {
      toast({
        title: "Describe Safety Incident / Hazard",
        description: "Please summarize the near-miss or hazard so HSE can follow up.",
        variant: "destructive",
      })
      return
    }

    setIsSubmitting(true)
    try {
      const allPpeVerified = selectedPpe.length >= 4
      const created = await createSafetyChecklist({
        userName: profile.name,
        userEmail: profile.email,
        department: normalizeDepartmentName(profile.department) || profile.department || "General",
        shiftDate,
        workLocation: workLocation.trim(),
        linkedAttendanceId: linkedAttendanceId !== "none" ? linkedAttendanceId : null,
        linkedWorkOrderId: linkedWorkOrderId !== "none" ? linkedWorkOrderId : null,
        ppeItems: selectedPpe,
        allPpeVerified,
        hazardAssessment: hazardAssessment.trim(),
        incidentFlag,
        incidentSummary: incidentFlag ? incidentSummary.trim() : null,
      })

      await createAuditLog({
        eventType: incidentFlag ? "HSE Incident Flagged" : "HSE Safety Sign-Off",
        description: `${profile.name} submitted pre-shift PPE checklist ${created.checklistNumber} at ${created.workLocation}${incidentFlag ? " (incident/hazard flagged for HSE follow-up)" : ""}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: incidentFlag ? "Checklist & Incident Logged" : "Pre-Shift Safety Sign-Off Saved",
        description: incidentFlag
          ? `${created.checklistNumber} has been flagged for urgent HSE follow-up.`
          : `${created.checklistNumber} verified and logged with HSE.`,
      })
      setSubmitOpen(false)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Submission Failed",
        description: error instanceof Error ? error.message : "Could not save safety checklist.",
        variant: "destructive",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const openReviewModal = (item: SafetyChecklistRecord, defaultDecision: "cleared" | "action_required" | "closed") => {
    setReviewTarget(item)
    setReviewDecision(defaultDecision)
    setFollowUpNotes(item.hseFollowUpNotes || "")
  }

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile || !reviewTarget) return
    setIsReviewing(true)
    try {
      await reviewSafetyChecklist(reviewTarget.id, reviewDecision, {
        reviewerName: profile.name,
        followUpNotes: followUpNotes.trim() || null,
      })
      await createAuditLog({
        eventType: "HSE Checklist Reviewed",
        description: `${profile.name} marked ${reviewTarget.checklistNumber} (${reviewTarget.userName}) as ${reviewDecision}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: "HSE Review Saved",
        description: `${reviewTarget.checklistNumber} updated to ${STATUS_META[reviewDecision].label}.`,
      })
      setReviewTarget(null)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Review Failed",
        description: error instanceof Error ? error.message : "Could not update HSE checklist.",
        variant: "destructive",
      })
    } finally {
      setIsReviewing(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Checklists</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-navy">{counts.total}</div>
            <p className="text-xs text-muted-foreground mt-0.5">Pre-shift safety logs</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Awaiting HSE Review</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-sky-700">{counts.submitted}</div>
            <p className="text-xs text-muted-foreground mt-0.5">Standard sign-offs</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Action / Incidents</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={cn("text-2xl font-bold", counts.actionRequired > 0 ? "text-amber-600" : "text-navy")}>
              {counts.actionRequired}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">Flagged hazards or PPE gaps</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Cleared / Closed</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">{counts.cleared}</div>
            <p className="text-xs text-muted-foreground mt-0.5">{counts.fullPpe} with full PPE confirmed</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <CardTitle className="text-navy flex items-center gap-2">
              <HardHat className="h-5 w-5 text-steel-blue" />
              {mode === "hse"
                ? "HSE Pre-Shift PPE & Safety Compliance Queue"
                : mode === "department"
                  ? `${deptScope || "Department"} Pre-Shift Safety Checklists`
                  : "Pre-Shift Safety & PPE Checklists"}
            </CardTitle>
            <CardDescription>
              {mode === "hse"
                ? "Review field crew PPE sign-offs, clear pre-shift dispatches, and log structured incident follow-ups across ECG"
                : "Verify PPE readiness before field dispatch, link checks to shifts or work orders, and flag site hazards"}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={isLoading}>
              <RefreshCw className={cn("h-4 w-4 mr-1.5", isLoading && "animate-spin")} />
              Refresh
            </Button>
            {canSubmit && (
              <Button size="sm" className="bg-steel-blue hover:bg-steel-blue/90 text-white" onClick={handleOpenSubmit}>
                <Plus className="h-4 w-4 mr-1.5" />
                New Safety Sign-Off
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "all", label: "All" },
                { id: "action_required", label: "Action Required" },
                { id: "incidents", label: "Incidents Only" },
                { id: "submitted", label: "Submitted" },
                { id: "cleared", label: "Cleared" },
                { id: "closed", label: "Closed" },
              ].map((tab) => (
                <Button
                  key={tab.id}
                  type="button"
                  size="sm"
                  variant={statusFilter === tab.id ? "default" : "outline"}
                  className={statusFilter === tab.id ? "bg-steel-blue text-white" : ""}
                  onClick={() => setStatusFilter(tab.id)}
                >
                  {tab.label}
                </Button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search site, staff, or HSE #..."
                className="pl-8 h-9"
              />
            </div>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Loading safety checklists...
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
              No pre-shift safety checklists match the current filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((item) => {
                const statusInfo = STATUS_META[item.status]
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "rounded-lg border bg-white p-4 space-y-3",
                      item.incidentFlag && item.status !== "closed" && "border-amber-300 bg-amber-50/30",
                    )}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-steel-blue">
                            {item.checklistNumber}
                          </span>
                          <Badge variant="outline" className={statusInfo.badgeClass}>
                            {statusInfo.label}
                          </Badge>
                          <Badge
                            variant="outline"
                            className={
                              item.allPpeVerified
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : "bg-red-50 text-red-700 border-red-200"
                            }
                          >
                            {item.allPpeVerified
                              ? `PPE Verified (${item.ppeItems.length})`
                              : `Incomplete PPE (${item.ppeItems.length})`}
                          </Badge>
                          {item.incidentFlag && (
                            <Badge className="bg-red-600 text-white hover:bg-red-600">
                              <AlertTriangle className="h-3 w-3 mr-1" />
                              Incident / Hazard Flagged
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span className="font-medium text-navy">{item.userName}</span>
                          <span>{item.department}</span>
                          <span>Shift: {item.shiftDate}</span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-steel-blue" />
                            {item.workLocation}
                          </span>
                          {item.linkedAttendanceId && (
                            <span className="inline-flex items-center gap-1 text-steel-blue">
                              <Link2 className="h-3.5 w-3.5" />
                              Shift Linked
                            </span>
                          )}
                          {item.linkedWorkOrderId && (
                            <span className="inline-flex items-center gap-1 text-steel-blue">
                              <Wrench className="h-3.5 w-3.5" />
                              Work Order Linked
                            </span>
                          )}
                        </div>
                      </div>

                      {canReview && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {item.status !== "cleared" && !item.incidentFlag && (
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white"
                              onClick={() => openReviewModal(item, "cleared")}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                              Clear Dispatch
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-amber-300 text-amber-900 hover:bg-amber-50"
                            onClick={() =>
                              openReviewModal(item, item.incidentFlag ? "closed" : "action_required")
                            }
                          >
                            <ClipboardCheck className="h-3.5 w-3.5 mr-1" />
                            {item.incidentFlag ? "Log Follow-Up / Close" : "HSE Follow-Up"}
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="rounded-md bg-slate-50 border p-2.5 space-y-1">
                        <p className="font-semibold text-navy">Pre-Shift Hazard Assessment</p>
                        <p className="text-slate-700">{item.hazardAssessment}</p>
                        {item.ppeItems.length > 0 && (
                          <p className="text-[11px] text-muted-foreground pt-1">
                            Checked PPE: {item.ppeItems.join(" · ")}
                          </p>
                        )}
                      </div>

                      {(item.incidentFlag || item.hseFollowUpNotes) && (
                        <div className="rounded-md bg-amber-50/70 border border-amber-200 p-2.5 space-y-1.5">
                          {item.incidentSummary && (
                            <div>
                              <p className="font-semibold text-amber-950">Reported Hazard / Incident</p>
                              <p className="text-amber-900">{item.incidentSummary}</p>
                            </div>
                          )}
                          {item.hseFollowUpNotes && (
                            <div className={item.incidentSummary ? "border-t border-amber-200 pt-1.5" : ""}>
                              <p className="font-semibold text-navy">
                                HSE Follow-Up ({item.hseReviewerName || "HSE"})
                              </p>
                              <p className="text-slate-700">{item.hseFollowUpNotes}</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Submit Pre-Shift Safety Checklist Dialog */}
      <Dialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-navy">
              <ShieldCheck className="h-5 w-5 text-steel-blue" />
              Pre-Shift Safety &amp; PPE Sign-Off
            </DialogTitle>
            <DialogDescription>
              Confirm your protective gear and site hazard checks before starting field work or emergency call-outs.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateChecklist} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="hseDate">Shift Date</Label>
                <Input
                  id="hseDate"
                  type="date"
                  value={shiftDate}
                  onChange={(e) => setShiftDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="hseLoc">Work Site / Substation / Feeder</Label>
                <Input
                  id="hseLoc"
                  placeholder="e.g., Avenor 33kV Substation / Kaneshie Feeder 4"
                  value={workLocation}
                  onChange={(e) => setWorkLocation(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Link to Attendance Shift (Optional)</Label>
                <Select value={linkedAttendanceId} onValueChange={setLinkedAttendanceId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select shift" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not linked to a shift</SelectItem>
                    {recentShifts.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.date} · {s.location || s.dutyMode || "Shift"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Link to Work Order (Optional)</Label>
                <Select value={linkedWorkOrderId} onValueChange={setLinkedWorkOrderId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select ticket" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No work order linked</SelectItem>
                    {myWorkOrders.map((wo) => (
                      <SelectItem key={wo.id} value={wo.id}>
                        {wo.ticketNumber} · {wo.title.slice(0, 32)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label>PPE &amp; Safety Equipment Checklist ({selectedPpe.length} selected)</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border bg-slate-50 p-3">
                {STANDARD_PPE_ITEMS.map((item) => {
                  const checked = selectedPpe.includes(item)
                  return (
                    <label key={item} className="flex items-center gap-2 text-xs cursor-pointer">
                      <Checkbox checked={checked} onCheckedChange={() => togglePpeItem(item)} />
                      <span>{item}</span>
                    </label>
                  )
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="hseHazard">Site Hazard Assessment &amp; Isolation Notes</Label>
              <Textarea
                id="hseHazard"
                rows={3}
                placeholder="Confirm line isolation/earthing, traffic barriers, weather checks, or crew briefing..."
                value={hazardAssessment}
                onChange={(e) => setHazardAssessment(e.target.value)}
                required
              />
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <Label className="text-amber-950">Flag Safety Hazard / Near-Miss Incident</Label>
                  <p className="text-xs text-amber-800">
                    Alerts the HSE Department Head for structured follow-up and corrective action
                  </p>
                </div>
                <Switch checked={incidentFlag} onCheckedChange={setIncidentFlag} />
              </div>
              {incidentFlag && (
                <Textarea
                  rows={3}
                  placeholder="Describe the unsafe condition, damaged PPE, near-miss, or incident details..."
                  value={incidentSummary}
                  onChange={(e) => setIncidentSummary(e.target.value)}
                  required
                />
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSubmitOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                {isSubmitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Submit Safety Sign-Off
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* HSE Review & Incident Follow-Up Dialog */}
      <Dialog open={Boolean(reviewTarget)} onOpenChange={(open) => !open && setReviewTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-navy">HSE Compliance Review &amp; Follow-Up</DialogTitle>
            <DialogDescription>
              {reviewTarget?.checklistNumber} · {reviewTarget?.userName} ({reviewTarget?.department})
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitReview} className="space-y-4">
            <div className="space-y-1.5">
              <Label>HSE Determination</Label>
              <Select
                value={reviewDecision}
                onValueChange={(v) => setReviewDecision(v as "cleared" | "action_required" | "closed")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cleared">Cleared for Field Operations</SelectItem>
                  <SelectItem value="action_required">Action Required (PPE / Safety Remediation)</SelectItem>
                  <SelectItem value="closed">Incident Follow-Up Completed &amp; Closed</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hseNotes">HSE Follow-Up / Corrective Action Notes</Label>
              <Textarea
                id="hseNotes"
                rows={4}
                placeholder="Document corrective actions taken, replacement PPE issued, or site clearance confirmation..."
                value={followUpNotes}
                onChange={(e) => setFollowUpNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReviewTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isReviewing} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                {isReviewing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <XCircle className="hidden" />}
                Save HSE Decision
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
