"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import {
  Laptop,
  KeyRound,
  Plus,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Search,
  Trash2,
  Loader2,
  Wrench,
  PackageCheck,
  Tag,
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
  getITRequests,
  createITRequest,
  updateITRequest,
  deleteITRequest,
  createAuditLog,
  type ITRequestRecord,
  type ITRequestType,
  type ITRequestPriority,
  type ITRequestStatus,
} from "@/lib/api-client"
import { normalizeDepartmentName } from "@/lib/departments"

interface ITRequestsPanelProps {
  mode: "staff" | "it" | "admin"
  onChanged?: () => void
}

const REQUEST_TYPE_LABELS: Record<ITRequestType, string> = {
  equipment: "Hardware / Equipment",
  software: "Software / License",
  system_access: "System / Network Access",
  repair: "Device Repair / Replacement",
}

const STATUS_META: Record<ITRequestStatus, { label: string; badgeClass: string }> = {
  pending: { label: "Pending IT Review", badgeClass: "bg-amber-100 text-amber-900 border-amber-200" },
  approved: { label: "Approved", badgeClass: "bg-sky-100 text-sky-900 border-sky-200" },
  in_progress: { label: "Provisioning", badgeClass: "bg-indigo-100 text-indigo-900 border-indigo-200" },
  fulfilled: { label: "Fulfilled / Issued", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  rejected: { label: "Rejected", badgeClass: "bg-red-100 text-red-800 border-red-200" },
}

const PRIORITY_BADGES: Record<ITRequestPriority, string> = {
  low: "bg-slate-100 text-slate-700 border-slate-200",
  medium: "bg-blue-50 text-steel-blue border-blue-200",
  high: "bg-amber-100 text-amber-900 border-amber-200",
  urgent: "bg-red-100 text-red-800 border-red-200",
}

export function ITRequestsPanel({ mode, onChanged }: ITRequestsPanelProps) {
  const { profile } = useAuth()
  const [requests, setRequests] = useState<ITRequestRecord[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState("all")
  const [searchQuery, setSearchQuery] = useState("")

  // New IT request dialog
  const [createOpen, setCreateOpen] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [requestType, setRequestType] = useState<ITRequestType>("equipment")
  const [itemName, setItemName] = useState("")
  const [priority, setPriority] = useState<ITRequestPriority>("medium")
  const [justification, setJustification] = useState("")

  // IT Fulfillment / Review dialog
  const [manageTarget, setManageTarget] = useState<ITRequestRecord | null>(null)
  const [nextStatus, setNextStatus] = useState<ITRequestStatus>("approved")
  const [assetTag, setAssetTag] = useState("")
  const [assignedToName, setAssignedToName] = useState("")
  const [resolutionNotes, setResolutionNotes] = useState("")
  const [isUpdating, setIsUpdating] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const canManage = mode === "it" || mode === "admin"

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsLoading(true)
    try {
      const list = await getITRequests({ allUsers: canManage, userId: profile.uid })
      setRequests(list)
    } catch (error) {
      toast({
        title: "Failed to Load IT Requests",
        description: error instanceof Error ? error.message : "Could not load IT asset and access requests.",
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }, [profile, canManage])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const counts = useMemo(() => {
    const pending = requests.filter((r) => r.status === "pending").length
    const active = requests.filter((r) => r.status === "approved" || r.status === "in_progress").length
    const fulfilled = requests.filter((r) => r.status === "fulfilled").length
    const tagged = requests.filter((r) => Boolean(r.assetTag)).length
    return { total: requests.length, pending, active, fulfilled, tagged }
  }, [requests])

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return requests.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false
      if (!q) return true
      return (
        r.requestNumber.toLowerCase().includes(q) ||
        r.itemName.toLowerCase().includes(q) ||
        r.userName.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        (r.assetTag || "").toLowerCase().includes(q)
      )
    })
  }, [requests, statusFilter, searchQuery])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile) return
    if (itemName.trim().length < 2 || justification.trim().length < 5) {
      toast({
        title: "Incomplete Request",
        description: "Provide the requested equipment/system and business justification.",
        variant: "destructive",
      })
      return
    }
    setIsCreating(true)
    try {
      const created = await createITRequest({
        userName: profile.name,
        userEmail: profile.email,
        department: normalizeDepartmentName(profile.department) || profile.department || "General",
        requestType,
        itemName: itemName.trim(),
        priority,
        justification: justification.trim(),
      })
      await createAuditLog({
        eventType: "IT Request Submitted",
        description: `${profile.name} submitted ${REQUEST_TYPE_LABELS[requestType]} request ${created.requestNumber} (${created.itemName})`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: "IT Request Submitted",
        description: `${created.requestNumber} has been queued for the IT department.`,
      })
      setItemName("")
      setJustification("")
      setPriority("medium")
      setCreateOpen(false)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Submission Failed",
        description: error instanceof Error ? error.message : "Could not submit IT request.",
        variant: "destructive",
      })
    } finally {
      setIsCreating(false)
    }
  }

  const openManageDialog = (req: ITRequestRecord, presetStatus?: ITRequestStatus) => {
    setManageTarget(req)
    setNextStatus(presetStatus || (req.status === "pending" ? "approved" : "fulfilled"))
    setAssetTag(req.assetTag || "")
    setAssignedToName(req.assignedToName || profile?.name || "")
    setResolutionNotes(req.resolutionNotes || "")
  }

  const handleManageSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile || !manageTarget) return
    setIsUpdating(true)
    try {
      await updateITRequest(manageTarget.id, {
        status: nextStatus,
        assetTag: assetTag.trim() || null,
        assignedToName: assignedToName.trim() || profile.name,
        resolutionNotes: resolutionNotes.trim() || null,
        reviewedBy: profile.name,
      })
      await createAuditLog({
        eventType: "IT Request Updated",
        description: `${profile.name} updated ${manageTarget.requestNumber} (${manageTarget.itemName}) to ${nextStatus}${assetTag.trim() ? ` · Asset ${assetTag.trim()}` : ""}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: "IT Request Updated",
        description: `${manageTarget.requestNumber} marked as ${STATUS_META[nextStatus].label}.`,
      })
      setManageTarget(null)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Update Failed",
        description: error instanceof Error ? error.message : "Could not update IT request.",
        variant: "destructive",
      })
    } finally {
      setIsUpdating(false)
    }
  }

  const handleWithdraw = async (req: ITRequestRecord) => {
    setDeletingId(req.id)
    try {
      await deleteITRequest(req.id)
      toast({
        title: "Request Withdrawn",
        description: `${req.requestNumber} has been cancelled.`,
      })
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Failed to Withdraw",
        description: error instanceof Error ? error.message : "Could not delete IT request.",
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
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Requests</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-navy">{counts.total}</div>
            <p className="text-xs text-muted-foreground mt-0.5">Equipment &amp; access queue</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Pending Approval</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={cn("text-2xl font-bold", counts.pending > 0 ? "text-amber-600" : "text-navy")}>
              {counts.pending}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">Awaiting IT review</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">In Provisioning</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-steel-blue">{counts.active}</div>
            <p className="text-xs text-muted-foreground mt-0.5">Approved or being configured</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Fulfilled / Tagged</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">{counts.fulfilled}</div>
            <p className="text-xs text-muted-foreground mt-0.5">{counts.tagged} with ECG asset tags</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <CardTitle className="text-navy flex items-center gap-2">
              <Laptop className="h-5 w-5 text-steel-blue" />
              {canManage ? "IT Equipment, Asset & Access Provisioning Queue" : "IT Equipment & Access Requests"}
            </CardTitle>
            <CardDescription>
              {canManage
                ? "Approve hardware/software allocations, record ECG asset tags, and provision staff system access"
                : "Request laptops, field tablets, software licenses, system access, or hardware repairs from IT"}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
              New IT Request
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
            <div className="flex flex-wrap gap-1.5">
              {["all", "pending", "approved", "in_progress", "fulfilled", "rejected"].map((st) => (
                <Button
                  key={st}
                  type="button"
                  size="sm"
                  variant={statusFilter === st ? "default" : "outline"}
                  className={statusFilter === st ? "bg-steel-blue text-white" : ""}
                  onClick={() => setStatusFilter(st)}
                >
                  {st === "all" ? "All" : STATUS_META[st as ITRequestStatus].label}
                </Button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search item, asset tag, staff..."
                className="pl-8 h-9"
              />
            </div>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Loading IT requests...
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
              No IT asset or access requests found for this filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((req) => {
                const statusInfo = STATUS_META[req.status]
                const isOwnPending = req.userId === profile?.uid && req.status === "pending"
                return (
                  <div key={req.id} className="rounded-lg border bg-white p-4 space-y-2.5">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-steel-blue">{req.requestNumber}</span>
                          <Badge variant="outline" className={statusInfo.badgeClass}>
                            {statusInfo.label}
                          </Badge>
                          <Badge variant="outline" className={PRIORITY_BADGES[req.priority]}>
                            {req.priority.toUpperCase()}
                          </Badge>
                          <Badge variant="outline" className="text-[11px]">
                            {req.requestType === "system_access" ? (
                              <KeyRound className="h-3 w-3 mr-1" />
                            ) : req.requestType === "repair" ? (
                              <Wrench className="h-3 w-3 mr-1" />
                            ) : (
                              <Laptop className="h-3 w-3 mr-1" />
                            )}
                            {REQUEST_TYPE_LABELS[req.requestType]}
                          </Badge>
                          {req.assetTag && (
                            <Badge className="bg-slate-800 text-white hover:bg-slate-800 font-mono text-[11px]">
                              <Tag className="h-3 w-3 mr-1" />
                              {req.assetTag}
                            </Badge>
                          )}
                        </div>
                        <p className="font-semibold text-sm text-navy">{req.itemName}</p>
                        <p className="text-xs text-slate-700">{req.justification}</p>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                          <span>
                            Requester: <strong className="text-slate-700">{req.userName}</strong> ({req.department})
                          </span>
                          <span>Submitted {new Date(req.createdAt).toLocaleDateString()}</span>
                          {req.assignedToName && <span>Assigned IT: {req.assignedToName}</span>}
                          {req.fulfilledAt && (
                            <span className="text-emerald-700 font-medium">
                              Fulfilled {new Date(req.fulfilledAt).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canManage && req.status !== "fulfilled" && req.status !== "rejected" && (
                          <>
                            <Button
                              size="sm"
                              className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                              onClick={() => openManageDialog(req)}
                            >
                              <PackageCheck className="h-3.5 w-3.5 mr-1" />
                              Process / Issue
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="border-red-300 text-red-700 hover:bg-red-50"
                              onClick={() => openManageDialog(req, "rejected")}
                            >
                              <XCircle className="h-3.5 w-3.5 mr-1" />
                              Reject
                            </Button>
                          </>
                        )}
                        {isOwnPending && (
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

                    {req.resolutionNotes && (
                      <div className="rounded-md bg-slate-50 border px-3 py-2 text-xs text-slate-700">
                        <span className="font-semibold text-navy">IT Notes ({req.reviewedBy || "IT"}): </span>
                        {req.resolutionNotes}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create IT Request Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-navy">Submit IT Equipment or Access Request</DialogTitle>
            <DialogDescription>
              Track hardware allocation, ECG software licenses, and role-based system access cleanly with IT.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Request Category</Label>
                <Select value={requestType} onValueChange={(v) => setRequestType(v as ITRequestType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="equipment">Hardware / Equipment</SelectItem>
                    <SelectItem value="system_access">System / Network Access</SelectItem>
                    <SelectItem value="software">Software / License</SelectItem>
                    <SelectItem value="repair">Device Repair / Replacement</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Priority</Label>
                <Select value={priority} onValueChange={(v) => setPriority(v as ITRequestPriority)}>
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
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="itItem">Equipment, Software, or Access Needed</Label>
              <Input
                id="itItem"
                placeholder="e.g., Rugged Field Tablet / GIS Feeder Map Access / Laptop Charger"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="itJust">Operational Justification</Label>
              <Textarea
                id="itJust"
                rows={4}
                placeholder="Explain why this equipment or system access is required for your ECG role..."
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isCreating} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                {isCreating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Submit Request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* IT Fulfillment Dialog */}
      <Dialog open={Boolean(manageTarget)} onOpenChange={(open) => !open && setManageTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-navy">Process IT Asset / Access Request</DialogTitle>
            <DialogDescription>
              {manageTarget?.requestNumber} · {manageTarget?.itemName} ({manageTarget?.userName})
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleManageSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select value={nextStatus} onValueChange={(v) => setNextStatus(v as ITRequestStatus)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="approved">Approved</SelectItem>
                    <SelectItem value="in_progress">In Progress / Provisioning</SelectItem>
                    <SelectItem value="fulfilled">Fulfilled / Issued</SelectItem>
                    <SelectItem value="rejected">Rejected</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="itAssetTag">ECG Asset Tag / Access Ref (Optional)</Label>
                <Input
                  id="itAssetTag"
                  placeholder="e.g., ECG-AW-LT-042"
                  value={assetTag}
                  onChange={(e) => setAssetTag(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="itAssignee">Assigned IT Technician</Label>
              <Input
                id="itAssignee"
                placeholder="IT officer handling provisioning"
                value={assignedToName}
                onChange={(e) => setAssignedToName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="itNotes">Provisioning / Resolution Notes</Label>
              <Textarea
                id="itNotes"
                rows={3}
                placeholder="Serial number, account provisioned, pickup instructions, or rejection reason..."
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setManageTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isUpdating} className="bg-steel-blue hover:bg-steel-blue/90 text-white">
                {isUpdating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-1.5" />}
                Save Update
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
