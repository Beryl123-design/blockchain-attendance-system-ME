"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import {
  Receipt,
  Plus,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Wallet,
  Search,
  Download,
  Trash2,
  Loader2,
  Link2,
  Calendar,
  Wrench,
  FileText,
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
  getExpenseClaims,
  createExpenseClaim,
  reviewExpenseClaim,
  deleteExpenseClaim,
  getAttendanceRecords,
  getWorkOrders,
  hasFieldDutySegment,
  createAuditLog,
  type ExpenseClaimRecord,
  type ExpenseClaimStatus,
  type AttendanceRecord,
  type WorkOrderRecord,
} from "@/lib/api-client"

interface ExpenseClaimsPanelProps {
  mode: "staff" | "finance" | "audit" | "admin"
  onChanged?: () => void
}

const CLAIM_CATEGORIES = [
  "Emergency Call-Out Allowance",
  "Field Transport / Fuel",
  "Field Per Diem",
  "Tools & Materials Purchase",
  "Overtime Meal Allowance",
  "Other Official Expense",
] as const

const CLAIM_STATUS_META: Record<ExpenseClaimStatus, { label: string; className: string }> = {
  pending: { label: "Pending Finance Review", className: "bg-amber-100 text-amber-900 border-amber-200" },
  approved: { label: "Approved · Ready for Payout", className: "bg-sky-100 text-sky-900 border-sky-200" },
  paid: { label: "Paid & Reconciled", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  rejected: { label: "Rejected", className: "bg-red-100 text-red-800 border-red-200" },
}

type ClaimFilter = "pending" | "approved" | "paid" | "rejected" | "all"

function formatGhs(amount: number): string {
  return `GHS ${amount.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function buildShiftLabel(record: AttendanceRecord): string {
  const modeLabel =
    record.dutyMode === "emergency_callout"
      ? "Emergency Call-Out"
      : hasFieldDutySegment(record)
        ? "Field Work"
        : "Office Shift"
  const site = record.checkOutLocation || record.location || "Avenor Office"
  return `${record.date} · ${modeLabel} · ${site}`
}

export function ExpenseClaimsPanel({ mode, onChanged }: ExpenseClaimsPanelProps) {
  const { profile } = useAuth()
  const [claims, setClaims] = useState<ExpenseClaimRecord[]>([])
  const [myShifts, setMyShifts] = useState<AttendanceRecord[]>([])
  const [myOrders, setMyOrders] = useState<WorkOrderRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState<ClaimFilter>(
    mode === "finance" || mode === "admin" ? "pending" : "all",
  )
  const [searchQuery, setSearchQuery] = useState("")
  const [busyId, setBusyId] = useState<string | null>(null)

  // New claim dialog state
  const [submitOpen, setSubmitOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [category, setCategory] = useState<string>(CLAIM_CATEGORIES[0])
  const [amountInput, setAmountInput] = useState("")
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().split("T")[0])
  const [receiptRef, setReceiptRef] = useState("")
  const [linkedShiftId, setLinkedShiftId] = useState("none")
  const [linkedOrderId, setLinkedOrderId] = useState("none")
  const [description, setDescription] = useState("")

  // Review / Payout modal state (Finance / Admin)
  const [actionClaim, setActionClaim] = useState<ExpenseClaimRecord | null>(null)
  const [actionType, setActionType] = useState<"approved" | "rejected" | "paid">("approved")
  const [reviewComment, setReviewComment] = useState("")
  const [paymentRef, setPaymentRef] = useState("")

  const isReviewer = mode === "finance" || mode === "admin"
  const isAllUsersView = mode === "finance" || mode === "audit" || mode === "admin"

  const loadData = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const [fetchedClaims, shiftsRes, ordersList] = await Promise.all([
        getExpenseClaims({ allUsers: isAllUsersView, userId: profile.uid }),
        getAttendanceRecords({ userId: profile.uid }).catch(() => ({ records: [] as AttendanceRecord[] })),
        getWorkOrders({ allUsers: false, assignedToId: profile.uid }).catch(() => [] as WorkOrderRecord[]),
      ])
      setClaims(fetchedClaims)
      setMyShifts(shiftsRes.records || [])
      setMyOrders(ordersList || [])
    } catch (error) {
      console.error("Failed to load expense claims:", error)
      toast({
        title: "Sync Error",
        description: "Unable to load allowance and expense claims.",
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }, [profile, isAllUsersView])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleOpenSubmit = () => {
    setCategory(CLAIM_CATEGORIES[0])
    setAmountInput("")
    setExpenseDate(new Date().toISOString().split("T")[0])
    setReceiptRef("")
    const latestFieldShift = myShifts.find((s) => hasFieldDutySegment(s))
    setLinkedShiftId(latestFieldShift ? latestFieldShift.id : "none")
    setLinkedOrderId("none")
    setDescription("")
    setSubmitOpen(true)
  }

  const handleSubmitClaim = async () => {
    if (!profile) return
    const parsedAmount = Number(amountInput)
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast({
        title: "Invalid Amount",
        description: "Enter a valid claim amount in Ghana Cedis (GHS).",
        variant: "destructive",
      })
      return
    }
    if (description.trim().length < 5) {
      toast({
        title: "Justification Required",
        description: "Provide a brief justification (at least 5 characters) for Finance review.",
        variant: "destructive",
      })
      return
    }

    const matchedShift = linkedShiftId !== "none" ? myShifts.find((s) => s.id === linkedShiftId) : null
    const matchedOrder = linkedOrderId !== "none" ? myOrders.find((o) => o.id === linkedOrderId) : null

    setSubmitting(true)
    try {
      const created = await createExpenseClaim({
        userName: profile.name,
        userEmail: profile.email,
        department: profile.department,
        category,
        amount: parsedAmount,
        expenseDate,
        description: description.trim(),
        receiptReference: receiptRef.trim() || null,
        linkedAttendanceId: matchedShift?.id || null,
        linkedAttendanceLabel: matchedShift ? buildShiftLabel(matchedShift) : null,
        linkedWorkOrderId: matchedOrder?.id || null,
      })

      await createAuditLog({
        eventType: "Expense Claim Submitted",
        description: `${profile.name} submitted ${created.claimNumber} (${created.category}, ${formatGhs(created.amount)}) for Finance review`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: `Claim ${created.claimNumber} Submitted`,
        description: `${formatGhs(created.amount)} sent to Finance for approval and payout reconciliation.`,
      })
      setSubmitOpen(false)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Submission Failed",
        description: error instanceof Error ? error.message : "Could not submit expense claim.",
        variant: "destructive",
      })
    } finally {
      setSubmitting(false)
    }
  }

  const openReviewModal = (claim: ExpenseClaimRecord, nextAction: "approved" | "rejected" | "paid") => {
    setActionClaim(claim)
    setActionType(nextAction)
    setReviewComment("")
    setPaymentRef(
      nextAction === "paid"
        ? `ECG-PV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`
        : "",
    )
  }

  const handleConfirmAction = async () => {
    if (!actionClaim || !profile) return
    if (actionType === "rejected" && reviewComment.trim().length < 3) {
      toast({
        title: "Reason Required",
        description: "Add a brief Finance comment explaining why this claim is rejected.",
        variant: "destructive",
      })
      return
    }
    if (actionType === "paid" && paymentRef.trim().length < 3) {
      toast({
        title: "Payment Reference Required",
        description: "Enter a Finance payment voucher, bank, or MoMo reference number.",
        variant: "destructive",
      })
      return
    }

    setBusyId(actionClaim.id)
    try {
      await reviewExpenseClaim(actionClaim.id, actionType, {
        reviewerName: profile.name,
        reviewComment: reviewComment.trim() || null,
        paymentReference: actionType === "paid" ? paymentRef.trim() : null,
      })

      const auditLabel =
        actionType === "approved"
          ? "Expense Claim Approved"
          : actionType === "rejected"
            ? "Expense Claim Rejected"
            : "Expense Claim Reconciled & Paid"

      await createAuditLog({
        eventType: auditLabel,
        description: `${profile.name} marked ${actionClaim.claimNumber} (${actionClaim.userName}, ${formatGhs(actionClaim.amount)}) as ${actionType}${actionType === "paid" ? ` [Ref: ${paymentRef.trim()}]` : ""}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: auditLabel,
        description: `${actionClaim.claimNumber} (${formatGhs(actionClaim.amount)}) updated.`,
      })
      setActionClaim(null)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Finance Update Failed",
        description: error instanceof Error ? error.message : "Could not update claim status.",
        variant: "destructive",
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleWithdrawClaim = async (claim: ExpenseClaimRecord) => {
    if (!profile) return
    setBusyId(claim.id)
    try {
      await deleteExpenseClaim(claim.id)
      toast({
        title: `Claim ${claim.claimNumber} Withdrawn`,
        description: "Pending claim has been removed.",
      })
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Withdraw Failed",
        description: error instanceof Error ? error.message : "Could not delete pending claim.",
        variant: "destructive",
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleExportCsv = () => {
    const headers = [
      "Claim #",
      "Staff Name",
      "Department",
      "Expense Date",
      "Category",
      "Amount (GHS)",
      "Status",
      "Receipt Ref",
      "Linked Shift",
      "Reviewed By",
      "Payment Ref",
    ]
    const escape = (val: unknown) => `"${String(val ?? "").replace(/"/g, '""')}"`
    const rows = filteredClaims.map((c) =>
      [
        c.claimNumber,
        c.userName,
        c.department,
        c.expenseDate,
        c.category,
        c.amount.toFixed(2),
        c.status,
        c.receiptReference || "",
        c.linkedAttendanceLabel || "",
        c.reviewedBy || "",
        c.paymentReference || "",
      ]
        .map(escape)
        .join(","),
    )
    const csv = [headers.map(escape).join(","), ...rows].join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `ecg-expense-claims-${new Date().toISOString().split("T")[0]}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const stats = useMemo(() => {
    let pendingCount = 0
    let pendingTotal = 0
    let approvedCount = 0
    let approvedTotal = 0
    let paidCount = 0
    let paidTotal = 0
    let rejectedCount = 0

    for (const c of claims) {
      if (c.status === "pending") {
        pendingCount++
        pendingTotal += c.amount
      } else if (c.status === "approved") {
        approvedCount++
        approvedTotal += c.amount
      } else if (c.status === "paid") {
        paidCount++
        paidTotal += c.amount
      } else if (c.status === "rejected") {
        rejectedCount++
      }
    }
    return { pendingCount, pendingTotal, approvedCount, approvedTotal, paidCount, paidTotal, rejectedCount }
  }, [claims])

  const filteredClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return claims.filter((c) => {
      if (filterStatus !== "all" && c.status !== filterStatus) return false
      if (q) {
        const hay = [
          c.claimNumber,
          c.userName,
          c.department,
          c.category,
          c.description,
          c.receiptReference || "",
          c.paymentReference || "",
          c.linkedAttendanceLabel || "",
        ]
          .join(" ")
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [claims, filterStatus, searchQuery])

  return (
    <div className="space-y-4">
      <Card className="border-slate-200 shadow-none">
        <CardHeader className="pb-4 border-b border-slate-100">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <CardTitle className="text-lg text-navy flex items-center gap-2">
                <Receipt className="h-5 w-5 text-steel-blue" />
                {mode === "finance"
                  ? "Finance Allowance & Expense Claims Reconciliation"
                  : mode === "audit"
                    ? "Expense Claims & Payout Audit (Read-Only)"
                    : mode === "admin"
                      ? "ECG Field Allowances & Expense Claims"
                      : "Field Allowances & Expense Claims"}
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                {mode === "finance"
                  ? "Review call-out allowances, field transport/fuel receipts, and reconcile approved payouts with voucher references."
                  : mode === "audit"
                    ? "Inspect staff claims, Finance approvals, linked shifts, and payout voucher trails."
                    : "Submit emergency call-out allowances, field transport, or official expense claims linked to your shifts."}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              {isAllUsersView && filteredClaims.length > 0 && (
                <Button variant="outline" size="sm" onClick={handleExportCsv}>
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Export CSV
                </Button>
              )}
              {mode !== "audit" && (
                <Button
                  size="sm"
                  className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                  onClick={handleOpenSubmit}
                >
                  <Plus className="h-4 w-4 mr-1.5" />
                  Submit Claim
                </Button>
              )}
            </div>
          </div>

          {/* Financial KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4 mt-4 border-t border-slate-100">
            <button type="button" onClick={() => setFilterStatus("pending")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">
                Pending Review ({stats.pendingCount})
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-0.5">
                {formatGhs(stats.pendingTotal)}
              </p>
            </button>
            <button type="button" onClick={() => setFilterStatus("approved")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">
                Approved · Awaiting Payout ({stats.approvedCount})
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-sky-700 mt-0.5">
                {formatGhs(stats.approvedTotal)}
              </p>
            </button>
            <button type="button" onClick={() => setFilterStatus("paid")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">
                Reconciled &amp; Paid ({stats.paidCount})
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                {formatGhs(stats.paidTotal)}
              </p>
            </button>
            <button type="button" onClick={() => setFilterStatus("all")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">
                Total Claims Filed ({claims.length})
              </p>
              <p className="text-xl font-bold font-mono tabular-nums text-navy mt-0.5">
                {formatGhs(stats.pendingTotal + stats.approvedTotal + stats.paidTotal)}
              </p>
            </button>
          </div>
        </CardHeader>

        <CardContent className="pt-4 space-y-4">
          {/* Filter Toolbar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(
                [
                  { id: "pending", label: `Pending (${stats.pendingCount})` },
                  { id: "approved", label: `Approved (${stats.approvedCount})` },
                  { id: "paid", label: `Paid (${stats.paidCount})` },
                  { id: "rejected", label: `Rejected (${stats.rejectedCount})` },
                  { id: "all", label: "All" },
                ] as { id: ClaimFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterStatus(tab.id)}
                  className={cn(
                    "px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap",
                    filterStatus === tab.id ? "bg-white text-navy shadow-xs" : "text-slate-600 hover:text-slate-900",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-64">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search claim #, staff, voucher..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading expense claims...
            </div>
          ) : filteredClaims.length === 0 ? (
            <div className="py-12 text-center rounded-lg border border-dashed border-slate-200">
              <Receipt className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2.5 text-sm font-medium text-navy">No matching allowance or expense claims</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                {mode === "finance"
                  ? "Staff claims for emergency call-outs, fuel, or field per diem will appear here for Finance approval and reconciliation."
                  : "Click Submit Claim to log a field allowance, call-out transport, or official reimbursement request."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredClaims.map((claim) => {
                const statusMeta = CLAIM_STATUS_META[claim.status]
                const isOwn = profile && claim.userId === profile.uid
                const canReviewThisClaim = isReviewer && (mode === "admin" || !isOwn)
                const isBusy = busyId === claim.id

                return (
                  <div
                    key={claim.id}
                    className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5 hover:border-slate-300 transition-colors"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-steel-blue">
                            {claim.claimNumber}
                          </span>
                          <Badge variant="outline" className={cn("text-[11px]", statusMeta.className)}>
                            {statusMeta.label}
                          </Badge>
                          <Badge variant="outline" className="text-[11px] text-slate-700">
                            {claim.category}
                          </Badge>
                          {isAllUsersView && (
                            <Badge variant="outline" className="text-[11px] bg-slate-50">
                              {claim.department}
                            </Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                          <span className="text-lg font-bold font-mono tabular-nums text-navy">
                            {formatGhs(claim.amount)}
                          </span>
                          {isAllUsersView && (
                            <span className="text-xs font-medium text-slate-700">
                              Submitted by <strong className="text-navy">{claim.userName}</strong>
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-500">
                            <Calendar className="h-3 w-3" />
                            {claim.expenseDate}
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed">{claim.description}</p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-[11px] text-slate-600">
                          {claim.receiptReference && (
                            <span className="inline-flex items-center gap-1 font-mono">
                              <FileText className="h-3 w-3 text-slate-400" />
                              Receipt: {claim.receiptReference}
                            </span>
                          )}
                          {claim.linkedAttendanceLabel && (
                            <span className="inline-flex items-center gap-1 text-steel-blue font-medium">
                              <Link2 className="h-3 w-3" />
                              Shift: {claim.linkedAttendanceLabel}
                            </span>
                          )}
                          {claim.linkedWorkOrderId && (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <Wrench className="h-3 w-3" />
                              Linked to Work Order
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Reviewer & Owner Actions */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canReviewThisClaim && claim.status === "pending" && (
                          <>
                            <Button
                              size="sm"
                              disabled={isBusy}
                              onClick={() => openReviewModal(claim, "approved")}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => openReviewModal(claim, "rejected")}
                              className="border-red-300 text-red-700 hover:bg-red-50"
                            >
                              <XCircle className="h-3.5 w-3.5 mr-1.5" />
                              Reject
                            </Button>
                          </>
                        )}

                        {canReviewThisClaim && claim.status === "approved" && (
                          <Button
                            size="sm"
                            disabled={isBusy}
                            onClick={() => openReviewModal(claim, "paid")}
                            className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                          >
                            <Wallet className="h-3.5 w-3.5 mr-1.5" />
                            Mark Paid &amp; Reconcile
                          </Button>
                        )}

                        {isOwn && claim.status === "pending" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            onClick={() => void handleWithdrawClaim(claim)}
                            className="text-red-600 hover:text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5 mr-1" />
                            Withdraw
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Finance Decision / Reconciliation Footer */}
                    {(claim.reviewedBy || claim.paymentReference || claim.reviewComment) && (
                      <div
                        className={cn(
                          "rounded-md border px-3.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2",
                          claim.status === "paid"
                            ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                            : claim.status === "rejected"
                              ? "border-red-200 bg-red-50/70 text-red-950"
                              : "border-sky-200 bg-sky-50/60 text-sky-950",
                        )}
                      >
                        <div className="space-y-0.5">
                          {claim.reviewedBy && (
                            <p>
                              <span className="font-semibold">Finance Reviewer:</span> {claim.reviewedBy}
                            </p>
                          )}
                          {claim.reviewComment && <p className="text-[11px]">{claim.reviewComment}</p>}
                        </div>
                        {claim.paymentReference && (
                          <span className="font-mono text-[11px] font-semibold text-emerald-800">
                            Voucher / Ref: {claim.paymentReference}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Submit New Expense / Allowance Claim Dialog */}
      <Dialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-navy flex items-center gap-2">
              <Receipt className="h-4 w-4 text-steel-blue" />
              Submit Field Allowance or Expense Claim
            </DialogTitle>
            <DialogDescription>
              Claim call-out allowances, field transport, or official work expenses in GHS. Link your shift for faster
              Finance verification.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Claim Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CLAIM_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="claimAmount" className="text-xs font-medium">
                  Amount (GHS)
                </Label>
                <Input
                  id="claimAmount"
                  type="number"
                  min="1"
                  step="0.01"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="e.g., 180.00"
                  className="h-9 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="claimDate" className="text-xs font-medium">
                  Expense / Duty Date
                </Label>
                <Input
                  id="claimDate"
                  type="date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="h-9 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="claimReceipt" className="text-xs font-medium">
                  Receipt / Fuel Voucher Ref (Optional)
                </Label>
                <Input
                  id="claimReceipt"
                  value={receiptRef}
                  onChange={(e) => setReceiptRef(e.target.value)}
                  placeholder="e.g., GOIL-88412"
                  className="h-9 text-sm font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Link to Attendance Shift (Recommended)</Label>
              <Select value={linkedShiftId} onValueChange={setLinkedShiftId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Select a shift" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No shift linked</SelectItem>
                  {myShifts.slice(0, 12).map((shift) => (
                    <SelectItem key={shift.id} value={shift.id}>
                      {buildShiftLabel(shift)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {myOrders.length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Link to Work Order (Optional)</Label>
                <Select value={linkedOrderId} onValueChange={setLinkedOrderId}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select a work order" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No work order linked</SelectItem>
                    {myOrders.slice(0, 10).map((wo) => (
                      <SelectItem key={wo.id} value={wo.id}>
                        {wo.ticketNumber} · {wo.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="claimDesc" className="text-xs font-medium">
                Description &amp; Justification
              </Label>
              <Textarea
                id="claimDesc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g., Night emergency call-out transport from Avenor to Odorkor Substation for Feeder 4 outage."
                className="text-sm"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => setSubmitOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-steel-blue hover:bg-steel-blue/90 text-white"
              onClick={() => void handleSubmitClaim()}
              disabled={submitting}
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Submitting...
                </>
              ) : (
                "Submit to Finance"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Finance Approval / Rejection / Payout Reconciliation Dialog */}
      <Dialog open={Boolean(actionClaim)} onOpenChange={(open) => !open && setActionClaim(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-navy">
              {actionType === "approved"
                ? `Approve Claim ${actionClaim?.claimNumber}`
                : actionType === "rejected"
                  ? `Reject Claim ${actionClaim?.claimNumber}`
                  : `Reconcile Payout · ${actionClaim?.claimNumber}`}
            </DialogTitle>
            <DialogDescription>
              {actionType === "paid"
                ? "Record the payment voucher or disbursement reference to close this claim as paid."
                : "Your decision and comment will be recorded in the Finance audit trail."}
            </DialogDescription>
          </DialogHeader>

          {actionClaim && (
            <div className="space-y-3.5 py-1">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-navy">{actionClaim.userName}</span>
                  <span className="font-mono font-bold text-navy">{formatGhs(actionClaim.amount)}</span>
                </div>
                <p className="text-slate-600">
                  {actionClaim.category} · {actionClaim.department} · {actionClaim.expenseDate}
                </p>
                {actionClaim.linkedAttendanceLabel && (
                  <p className="text-steel-blue font-medium">Shift: {actionClaim.linkedAttendanceLabel}</p>
                )}
              </div>

              {actionType === "paid" && (
                <div className="space-y-1.5">
                  <Label htmlFor="finPayRef" className="text-xs font-medium">
                    Payment Voucher / Disbursement Reference
                  </Label>
                  <Input
                    id="finPayRef"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="e.g., ECG-PV-2026-0419"
                    className="h-9 text-sm font-mono"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="finComment" className="text-xs font-medium">
                  {actionType === "rejected" ? "Rejection Reason (Required)" : "Finance Note (Optional)"}
                </Label>
                <Textarea
                  id="finComment"
                  rows={3}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder={
                    actionType === "rejected"
                      ? "Explain why this claim cannot be approved..."
                      : actionType === "paid"
                        ? "e.g., Disbursed via ECG payroll bank batch"
                        : "e.g., Verified against approved emergency call-out shift"
                  }
                  className="text-sm"
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setActionClaim(null)}
              disabled={Boolean(busyId)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={actionType === "rejected" ? "destructive" : "default"}
              className={
                actionType === "approved"
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : actionType === "paid"
                    ? "bg-steel-blue hover:bg-steel-blue/90 text-white"
                    : ""
              }
              onClick={() => void handleConfirmAction()}
              disabled={Boolean(busyId)}
            >
              {busyId ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : actionType === "approved" ? (
                "Confirm Approval"
              ) : actionType === "rejected" ? (
                "Confirm Rejection"
              ) : (
                "Mark Paid & Reconcile"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
