"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import {
  ClipboardList,
  CalendarRange,
  Plus,
  RefreshCw,
  CheckCircle2,
  XCircle,
  PackageCheck,
  Trash2,
  Search,
  Loader2,
  Clock,
  MapPin,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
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
  getOfficeRequisitions,
  createOfficeRequisition,
  reviewOfficeRequisition,
  deleteOfficeRequisition,
  createAuditLog,
  type OfficeRequisitionRecord,
  type OfficeRequisitionPriority,
  type OfficeRequisitionStatus,
} from "@/lib/api-client"
import { departmentsMatch, normalizeDepartmentName } from "@/lib/departments"
import { ShiftRosterCalendar, type ShiftRosterCalendarProps } from "@/components/shift-roster-calendar"

// =============================================================================
// 1. Office / Procurement / Stores / HR / Legal Requisitions Panel
// =============================================================================

interface OfficeRequisitionsPanelProps {
  mode: "staff" | "reviewer" | "admin"
  reviewerDepartment?: string
  onChanged?: () => void
}

const TARGET_UNITS = [
  "Procurement & Stores",
  "Administration",
  "Human Resources",
  "Legal",
  "Commercial",
] as const

const REQUISITION_CATEGORIES = [
  "Office Supplies & Stationery",
  "Materials & Stores Issue",
  "Vendor / Procurement Request",
  "HR Letter / Onboarding Support",
  "Legal Contract / Compliance Review",
  "Facility / Fleet Booking",
] as const

const REQ_STATUS_META: Record<OfficeRequisitionStatus, { label: string; badgeClass: string }> = {
  pending: { label: "Pending Review", badgeClass: "bg-amber-100 text-amber-900 border-amber-200" },
  approved: { label: "Approved", badgeClass: "bg-sky-100 text-sky-900 border-sky-200" },
  fulfilled: { label: "Fulfilled / Issued", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  rejected: { label: "Rejected", badgeClass: "bg-red-100 text-red-800 border-red-200" },
}

const PRIORITY_BADGES: Record<OfficeRequisitionPriority, string> = {
  low: "bg-slate-100 text-slate-700 border-slate-200",
  medium: "bg-blue-50 text-steel-blue border-blue-200",
  high: "bg-amber-100 text-amber-900 border-amber-200",
  urgent: "bg-red-100 text-red-800 border-red-200",
}

function unitMatchesReviewerDepartment(targetUnit: string, reviewerDept: string): boolean {
  const u = targetUnit.toLowerCase()
  const d = normalizeDepartmentName(reviewerDept).toLowerCase()
  if (!d) return true
  if (d === "procurement") return u.includes("procurement") || u.includes("stores")
  if (d === "human resources") return u.includes("human resources") || u.includes("hr")
  if (d === "administration") return u.includes("administration")
  if (d === "legal") return u.includes("legal")
  if (d === "commercial") return u.includes("commercial")
  return true
}

export function OfficeRequisitionsPanel({
  mode,
  reviewerDepartment,
  onChanged,
}: OfficeRequisitionsPanelProps) {
  const { profile } = useAuth()
  const [requisitions, setRequisitions] = useState<OfficeRequisitionRecord[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState("all")
  const [unitFilter, setUnitFilter] = useState("mine_or_unit")
  const [searchQuery, setSearchQuery] = useState("")

  // New Requisition Dialog
  const [createOpen, setCreateOpen] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [targetUnit, setTargetUnit] = useState<string>(TARGET_UNITS[0])
  const [category, setCategory] = useState<string>(REQUISITION_CATEGORIES[0])
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [quantity, setQuantity] = useState("1")
  const [estimatedCostGhs, setEstimatedCostGhs] = useState("")
  const [priority, setPriority] = useState<OfficeRequisitionPriority>("medium")
  const [neededByDate, setNeededByDate] = useState("")

  // Review Dialog
  const [reviewTarget, setReviewTarget] = useState<OfficeRequisitionRecord | null>(null)
  const [reviewDecision, setReviewDecision] = useState<"approved" | "fulfilled" | "rejected">("approved")
  const [approverComment, setApproverComment] = useState("")
  const [isReviewing, setIsReviewing] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const canReview = mode === "reviewer" || mode === "admin"

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsLoading(true)
    try {
      const list = await getOfficeRequisitions({ allUsers: canReview, requesterId: profile.uid })
      setRequisitions(list)
    } catch (error) {
      toast({
        title: "Failed to Load Requisitions",
        description: error instanceof Error ? error.message : "Could not load departmental requisitions.",
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }, [profile, canReview])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const visibleRequisitions = useMemo(() => {
    if (mode !== "reviewer" || !reviewerDepartment || unitFilter === "all") {
      return requisitions
    }
    return requisitions.filter(
      (r) =>
        unitMatchesReviewerDepartment(r.targetUnit, reviewerDepartment) ||
        departmentsMatch(r.department, reviewerDepartment) ||
        r.requesterId === profile?.uid,
    )
  }, [requisitions, mode, reviewerDepartment, unitFilter, profile?.uid])

  const counts = useMemo(() => {
    const pending = visibleRequisitions.filter((r) => r.status === "pending").length
    const approved = visibleRequisitions.filter((r) => r.status === "approved").length
    const fulfilled = visibleRequisitions.filter((r) => r.status === "fulfilled").length
    const totalEst = visibleRequisitions
      .filter((r) => r.status !== "rejected")
      .reduce((sum, r) => sum + (Number(r.estimatedCostGhs) || 0), 0)
    return { total: visibleRequisitions.length, pending, approved, fulfilled, totalEst }
  }, [visibleRequisitions])

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return visibleRequisitions.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false
      if (!q) return true
      return (
        r.reqNumber.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.requesterName.toLowerCase().includes(q) ||
        r.targetUnit.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q)
      )
    })
  }, [visibleRequisitions, statusFilter, searchQuery])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile) return
    if (title.trim().length < 2 || description.trim().length < 5) {
      toast({
        title: "Incomplete Requisition",
        description: "Provide a clear request title and description.",
        variant: "destructive",
      })
      return
    }
    setIsCreating(true)
    try {
      const parsedCost = estimatedCostGhs.trim() ? Number(estimatedCostGhs) : null
      const created = await createOfficeRequisition({
        requesterName: profile.name,
        requesterEmail: profile.email,
        department: normalizeDepartmentName(profile.department) || profile.department || "General",
        targetUnit,
        category,
        title: title.trim(),
        description: description.trim(),
        quantity: Math.max(1, Number(quantity) || 1),
        estimatedCostGhs: parsedCost !== null && Number.isFinite(parsedCost) ? parsedCost : null,
        priority,
        neededByDate: neededByDate || null,
      })
      await createAuditLog({
        eventType: "Requisition Submitted",
        description: `${profile.name} submitted requisition ${created.reqNumber} (${created.title}) to ${created.targetUnit}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: "Requisition Submitted",
        description: `${created.reqNumber} has been routed to ${created.targetUnit}.`,
      })
      setTitle("")
      setDescription("")
      setQuantity("1")
      setEstimatedCostGhs("")
      setNeededByDate("")
      setCreateOpen(false)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Submission Failed",
        description: error instanceof Error ? error.message : "Could not submit requisition.",
        variant: "destructive",
      })
    } finally {
      setIsCreating(false)
    }
  }

  const handleReview = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile || !reviewTarget) return
    setIsReviewing(true)
    try {
      await reviewOfficeRequisition(reviewTarget.id, reviewDecision, {
        approverName: profile.name,
        approverComment: approverComment.trim() || null,
      })
      await createAuditLog({
        eventType: "Requisition Reviewed",
        description: `${profile.name} marked ${reviewTarget.reqNumber} (${reviewTarget.title}) as ${reviewDecision}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: "Requisition Updated",
        description: `${reviewTarget.reqNumber} is now ${REQ_STATUS_META[reviewDecision].label}.`,
      })
      setReviewTarget(null)
      setApproverComment("")
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Update Failed",
        description: error instanceof Error ? error.message : "Could not update requisition.",
        variant: "destructive",
      })
    } finally {
      setIsReviewing(false)
    }
  }

  const handleWithdraw = async (req: OfficeRequisitionRecord) => {
    setDeletingId(req.id)
    try {
      await deleteOfficeRequisition(req.id)
      toast({ title: "Requisition Withdrawn", description: `${req.reqNumber} has been removed.` })
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Withdraw Failed",
        description: error instanceof Error ? error.message : "Could not delete requisition.",
        variant: "destructive",
      })
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Pending Approval</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={cn("text-2xl font-bold", counts.pending > 0 ? "text-amber-600" : "text-navy")}>
              {counts.pending}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">Awaiting unit review</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Approved / Sourcing</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-steel-blue">{counts.approved}</div>
            <p className="text-xs text-muted-foreground mt-0.5">Ready for fulfillment</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Fulfilled / Issued</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">{counts.fulfilled}</div>
            <p className="text-xs text-muted-foreground mt-0.5">Completed requests</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Est. Value (Active)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-navy">
              GHS {counts.totalEst.toLocaleString("en-GH", { maximumFractionDigits: 0 })}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{counts.total} total requisitions</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <CardTitle className="text-navy flex items-center gap-2">
              <ClipboardList className="h-5 w-5 text-steel-blue" />
              {canReview ? "Departmental Requisitions & Service Requests" : "My Office & Stores Requisitions"}
            </CardTitle>
            <CardDescription>
              {canReview
                ? "Review, approve, and fulfill Procurement & Stores, Administration, HR, and Legal requisitions"
                : "Submit stationery, materials/stores, HR letter, facility booking, or legal review requests"}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {mode === "reviewer" && reviewerDepartment && (
              <Select value={unitFilter} onValueChange={setUnitFilter}>
                <SelectTrigger className="h-9 w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="mine_or_unit">{reviewerDepartment} Queue</SelectItem>
                  <SelectItem value="all">All ECG Units</SelectItem>
                </SelectContent>
              </Select>
            )}
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={isLoading}>
              <RefreshCw className={cn("h-4 w-4 mr-1.5", isLoading && "animate-spin")} />
              Refresh
            </Button>
            <Button
              size="sm"
              className="bg-steel-blue hover:bg-steel-blue/90 text-white"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              New Requisition
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
            <div className="flex flex-wrap gap-1.5">
              {["all", "pending", "approved", "fulfilled", "rejected"].map((st) => (
                <Button
                  key={st}
                  type="button"
                  size="sm"
                  variant={statusFilter === st ? "default" : "outline"}
                  className={statusFilter === st ? "bg-steel-blue text-white" : ""}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === "all" ? "All" : REQ_STATUS_META[st as OfficeRequisitionStatus].label}
                </Button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search REQ #, item, unit..."
                className="pl-8 h-9"
              />
            </div>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Loading requisitions...
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
              No departmental requisitions match this filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((req) => {
                const statusInfo = REQ_STATUS_META[req.status]
                const isSelf = req.requesterId === profile?.uid
                const canDecide = canReview && (mode === "admin" || !isSelf) && req.status !== "fulfilled" && req.status !== "rejected"
                return (
                  <div key={req.id} className="rounded-lg border bg-white p-4 space-y-2.5">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-steel-blue">{req.reqNumber}</span>
                          <Badge variant="outline" className={statusInfo.badgeClass}>
                            {statusInfo.label}
                          </Badge>
                          <Badge variant="outline" className={PRIORITY_BADGES[req.priority]}>
                            {req.priority.toUpperCase()}
                          </Badge>
                          <Badge variant="outline" className="text-[11px] bg-slate-50">
                            To: {req.targetUnit}
                          </Badge>
                          <Badge variant="outline" className="text-[11px]">
                            Qty: {req.quantity}
                          </Badge>
                          {typeof req.estimatedCostGhs === "number" && (
                            <Badge variant="outline" className="text-[11px] font-mono">
                              Est. GHS {req.estimatedCostGhs.toLocaleString("en-GH", { minimumFractionDigits: 2 })}
                            </Badge>
                          )}
                        </div>
                        <p className="font-semibold text-sm text-navy">
                          {req.title} <span className="text-xs font-normal text-muted-foreground">· {req.category}</span>
                        </p>
                        <p className="text-xs text-slate-700">{req.description}</p>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                          <span>
                            By <strong className="text-slate-700">{req.requesterName}</strong> ({req.department})
                          </span>
                          <span>Submitted {new Date(req.createdAt).toLocaleDateString()}</span>
                          {req.neededByDate && <span>Needed by {req.neededByDate}</span>}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canDecide && (
                          <>
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white"
                              onClick={() => {
                                setReviewTarget(req)
                                setReviewDecision(req.status === "approved" ? "fulfilled" : "approved")
                                setApproverComment(req.approverComment || "")
                              }}
                            >
                              {req.status === "approved" ? (
                                <>
                                  <PackageCheck className="h-3.5 w-3.5 mr-1" />
                                  Mark Fulfilled
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                                  Approve / Fulfill
                                </>
                              )}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="border-red-300 text-red-700 hover:bg-red-50"
                              onClick={() => {
                                setReviewTarget(req)
                                setReviewDecision("rejected")
                                setApproverComment(req.approverComment || "")
                              }}
                            >
                              <XCircle className="h-3.5 w-3.5 mr-1" />
                              Reject
                            </Button>
                          </>
                        )}
                        {isSelf && req.status === "pending" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-red-600 border-red-200 hover:bg-red-50"
                            disabled={deletingId === req.id}
                            onClick={() => void handleWithdraw(req)}
                          >
                            <Trash2 className="h-3.5 w-3.5 mr-1" />
                            Withdraw
                          </Button>
                        )}
                      </div>
                    </div>

                    {req.approverComment && (
                      <div className="rounded-md bg-slate-50 border px-3 py-2 text-xs text-slate-700">
                        <span className="font-semibold text-navy">Unit Response ({req.approverName || "Approver"}): </span>
                        {req.approverComment}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* New Requisition Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-navy">New Departmental Requisition</DialogTitle>
            <DialogDescription>
              Route supplies, stores material issues, procurement, HR, or legal requests to the responsible ECG unit.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Responsible Unit</Label>
                <Select value={targetUnit} onValueChange={setTargetUnit}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TARGET_UNITS.map((u) => (
                      <SelectItem key={u} value={u}>
                        {u}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REQUISITION_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reqTitle">Item / Request Title</Label>
              <Input
                id="reqTitle"
                placeholder="e.g., 10x Insulated Climbing Belts / Pool Vehicle Booking / Contract Review"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="reqQty">Quantity</Label>
                <Input
                  id="reqQty"
                  type="number"
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reqCost">Est. Cost (GHS)</Label>
                <Input
                  id="reqCost"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Optional"
                  value={estimatedCostGhs}
                  onChange={(e) => setEstimatedCostGhs(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Priority</Label>
                <Select value={priority} onValueChange={(v) => setPriority(v as OfficeRequisitionPriority)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="urgent">Urgent</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reqDate">Needed By</Label>
                <Input
                  id="reqDate"
                  type="date"
                  value={neededByDate}
                  onChange={(e) => setNeededByDate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reqDesc">Details &amp; Justification</Label>
              <Textarea
                id="reqDesc"
                rows={3}
                placeholder="Specify specifications, store code, delivery location, or operational need..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isCreating} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                {isCreating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Submit Requisition
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Review Requisition Dialog */}
      <Dialog open={Boolean(reviewTarget)} onOpenChange={(open) => !open && setReviewTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-navy">Process Departmental Requisition</DialogTitle>
            <DialogDescription>
              {reviewTarget?.reqNumber} · {reviewTarget?.title} ({reviewTarget?.requesterName})
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReview} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Decision</Label>
              <Select
                value={reviewDecision}
                onValueChange={(v) => setReviewDecision(v as "approved" | "fulfilled" | "rejected")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="approved">Approve Requisition</SelectItem>
                  <SelectItem value="fulfilled">Mark Fulfilled / Issued</SelectItem>
                  <SelectItem value="rejected">Reject Requisition</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reqNotes">Approval / Stores Issue Notes</Label>
              <Textarea
                id="reqNotes"
                rows={3}
                placeholder="Stores voucher number, pickup instructions, or rejection reason..."
                value={approverComment}
                onChange={(e) => setApproverComment(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReviewTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isReviewing} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                {isReviewing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Save Decision
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// =============================================================================
// 2. HR & Department Shift Roster Panel
// =============================================================================

export function ShiftRosterPanel(props: ShiftRosterCalendarProps) {
  return <ShiftRosterCalendar {...props} />
}
