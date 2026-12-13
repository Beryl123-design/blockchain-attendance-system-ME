"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import {
  Wrench,
  Plus,
  RefreshCw,
  MapPin,
  Navigation,
  Clock,
  CheckCircle2,
  XCircle,
  Play,
  Truck,
  ExternalLink,
  Search,
  Loader2,
  Link2,
  UserCheck,
  AlertTriangle,
  Map as MapIcon,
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
  getWorkOrders,
  createWorkOrder,
  updateWorkOrder,
  getUsers,
  getAttendanceRecords,
  createAuditLog,
  type WorkOrderRecord,
  type WorkOrderPriority,
  type WorkOrderStatus,
  type AppUser,
  type AttendanceRecord,
} from "@/lib/api-client"
import { departmentsMatch, normalizeDepartmentName, supportsWorkOrders } from "@/lib/departments"
import { OsmMapView, type OsmMapPin } from "@/components/osm-map-view"
import { getOsmExternalUrl, reverseGeocodeCoords, useReverseGeocode } from "@/lib/osm-geocoder"

interface WorkOrdersPanelProps {
  mode: "supervisor" | "employee" | "admin"
  department?: string
  teamMembers?: AppUser[]
  onChanged?: () => void
}

const WORK_ORDER_CATEGORIES = [
  "Fault Restoration",
  "Emergency Outage",
  "Meter Installation / Reading",
  "Preventive Maintenance",
  "Line Inspection",
  "Customer Service Call",
] as const

const PRIORITY_STYLES: Record<WorkOrderPriority, { label: string; className: string }> = {
  critical: { label: "Critical", className: "bg-red-100 text-red-800 border-red-200" },
  high: { label: "High", className: "bg-amber-100 text-amber-900 border-amber-200" },
  medium: { label: "Medium", className: "bg-blue-100 text-steel-blue border-blue-200" },
  low: { label: "Low", className: "bg-slate-100 text-slate-700 border-slate-200" },
}

const STATUS_STYLES: Record<WorkOrderStatus, { label: string; className: string }> = {
  assigned: { label: "Assigned", className: "bg-slate-100 text-slate-800 border-slate-200" },
  en_route: { label: "En Route", className: "bg-sky-100 text-sky-900 border-sky-200" },
  in_progress: { label: "In Progress", className: "bg-amber-100 text-amber-900 border-amber-200" },
  completed: { label: "Completed", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  cancelled: { label: "Cancelled", className: "bg-red-50 text-red-700 border-red-200" },
}

type FilterTab = "open" | "assigned" | "in_progress" | "completed" | "all"

function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
}

export function WorkOrdersPanel({ mode, department, teamMembers, onChanged }: WorkOrdersPanelProps) {
  const { profile } = useAuth()
  const [orders, setOrders] = useState<WorkOrderRecord[]>([])
  const [assignableStaff, setAssignableStaff] = useState<AppUser[]>([])
  const [myShifts, setMyShifts] = useState<AttendanceRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [filterTab, setFilterTab] = useState<FilterTab>("open")
  const [searchQuery, setSearchQuery] = useState("")
  const [busyId, setBusyId] = useState<string | null>(null)

  // Create work order dialog state
  const [createOpen, setCreateOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState("")
  const [category, setCategory] = useState<string>(WORK_ORDER_CATEGORIES[0])
  const [priority, setPriority] = useState<WorkOrderPriority>("medium")
  const [location, setLocation] = useState("")
  const [targetLat, setTargetLat] = useState<number | null>(null)
  const [targetLng, setTargetLng] = useState<number | null>(null)
  const [capturingCreateGps, setCapturingCreateGps] = useState(false)
  const [assignedToId, setAssignedToId] = useState("")
  const [dueDate, setDueDate] = useState(() => new Date().toISOString().split("T")[0])
  const [description, setDescription] = useState("")

  // Complete work order dialog state
  const [completingOrder, setCompletingOrder] = useState<WorkOrderRecord | null>(null)
  const [completionNotes, setCompletionNotes] = useState("")
  const [completionLat, setCompletionLat] = useState<number | null>(null)
  const [completionLng, setCompletionLng] = useState<number | null>(null)
  const [capturingCompleteGps, setCapturingCompleteGps] = useState(false)
  const [completeGpsError, setCompleteGpsError] = useState<string | null>(null)
  const [selectedShiftId, setSelectedShiftId] = useState<string>("auto")
  const [showDispatchMap, setShowDispatchMap] = useState(true)

  const { place: createOsmPlace } = useReverseGeocode(targetLat, targetLng, targetLat !== null && targetLng !== null)
  const { place: completeOsmPlace } = useReverseGeocode(
    completionLat,
    completionLng,
    completionLat !== null && completionLng !== null,
  )

  const canCreate = mode === "supervisor" || mode === "admin"
  const scopedDept = normalizeDepartmentName(department || profile?.department)

  const loadData = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    try {
      const [fetchedOrders, staffList, shiftsRes] = await Promise.all([
        getWorkOrders({ allUsers: mode !== "employee", assignedToId: profile.uid }),
        canCreate
          ? teamMembers && teamMembers.length > 0
            ? Promise.resolve(teamMembers)
            : getUsers(profile).catch(() => [] as AppUser[])
          : Promise.resolve([] as AppUser[]),
        getAttendanceRecords({ userId: profile.uid }).catch(() => ({ records: [] as AttendanceRecord[] })),
      ])

      const filteredOrders =
        mode === "supervisor"
          ? fetchedOrders.filter(
              (o) =>
                departmentsMatch(o.department, scopedDept) ||
                o.assignedById === profile.uid ||
                o.assignedToId === profile.uid,
            )
          : fetchedOrders

      setOrders(filteredOrders)
      setMyShifts(shiftsRes.records || [])

      if (canCreate) {
        const eligible = staffList.filter((u) => {
          if (u.status !== "Active") return false
          if (mode === "supervisor") {
            return u.role === "employee" && departmentsMatch(u.department, scopedDept)
          }
          // Admin can dispatch to any active employee or supervisor in a field/work-order department
          return u.role !== "admin" && supportsWorkOrders(u.department)
        })
        setAssignableStaff(eligible)
      }
    } catch (error) {
      console.error("Failed to load work orders:", error)
      toast({
        title: "Sync Error",
        description: "Unable to load field work orders.",
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }, [profile, mode, canCreate, teamMembers, scopedDept])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const activeShift = useMemo(
    () => myShifts.find((s) => !s.checkOut && s.status !== "out") || null,
    [myShifts],
  )

  const captureGps = (target: "create" | "complete", silent = false) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      if (target === "complete") setCompleteGpsError("Geolocation is unavailable on this browser.")
      return
    }
    if (target === "create") setCapturingCreateGps(true)
    else {
      setCapturingCompleteGps(true)
      setCompleteGpsError(null)
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1_000_000) / 1_000_000
        const lng = Math.round(pos.coords.longitude * 1_000_000) / 1_000_000
        if (target === "create") {
          setTargetLat(lat)
          setTargetLng(lng)
          setCapturingCreateGps(false)
        } else {
          setCompletionLat(lat)
          setCompletionLng(lng)
          setCapturingCompleteGps(false)
        }
        void reverseGeocodeCoords(lat, lng).then((place) => {
          const areaLabel = place && !place.fallback ? place.label : null
          if (target === "create" && areaLabel) {
            setLocation((prev) => (!prev.trim() ? areaLabel : prev))
          }
          if (!silent) {
            toast({
              title: "GPS Coordinates Pinned",
              description: areaLabel
                ? `Pinned ${areaLabel} (${lat.toFixed(5)}, ${lng.toFixed(5)}) via OpenStreetMap.`
                : `Captured ${lat.toFixed(5)}, ${lng.toFixed(5)}.`,
            })
          }
        })
      },
      () => {
        if (target === "create") {
          setCapturingCreateGps(false)
          if (!silent) {
            toast({
              title: "GPS Unavailable",
              description: "Could not read GPS location. You can still dispatch with the site address.",
              variant: "destructive",
            })
          }
        } else {
          setCapturingCompleteGps(false)
          setCompleteGpsError("Could not acquire GPS automatically. Retry or submit with completion notes.")
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }

  const handleOpenCreate = () => {
    setTitle("")
    setCategory(WORK_ORDER_CATEGORIES[0])
    setPriority("medium")
    setLocation("")
    setTargetLat(null)
    setTargetLng(null)
    setDescription("")
    setDueDate(new Date().toISOString().split("T")[0])
    setAssignedToId(assignableStaff[0]?.uid || assignableStaff[0]?.id || "")
    setCreateOpen(true)
  }

  const handleCreateOrder = async () => {
    if (!profile) return
    if (!title.trim() || !location.trim() || description.trim().length < 3) {
      toast({
        title: "Incomplete Work Order",
        description: "Provide a job title, field site location, and work description.",
        variant: "destructive",
      })
      return
    }
    const assignee = assignableStaff.find((u) => u.uid === assignedToId || u.id === assignedToId)
    if (!assignee) {
      toast({
        title: "Assignee Required",
        description: "Select a field staff member to dispatch this work order to.",
        variant: "destructive",
      })
      return
    }

    setCreating(true)
    try {
      const created = await createWorkOrder({
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
        department: mode === "supervisor" ? scopedDept || assignee.department : assignee.department,
        location: location.trim(),
        latitude: targetLat,
        longitude: targetLng,
        assignedToId: assignee.uid || assignee.id,
        assignedToName: assignee.name,
        assignedToEmail: assignee.email,
        assignedByName: profile.name,
        dueDate: dueDate || null,
      })

      await createAuditLog({
        eventType: "Work Order Dispatched",
        description: `${profile.name} dispatched ${created.ticketNumber} (${created.title}) to ${assignee.name} at ${created.location}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: `Work Order ${created.ticketNumber} Dispatched`,
        description: `Assigned to ${assignee.name} (${created.location}).`,
      })
      setCreateOpen(false)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Dispatch Failed",
        description: error instanceof Error ? error.message : "Could not create work order.",
        variant: "destructive",
      })
    } finally {
      setCreating(false)
    }
  }

  const handleQuickProgress = async (order: WorkOrderRecord, nextStatus: "en_route" | "in_progress") => {
    if (!profile) return
    setBusyId(order.id)
    try {
      const nowIso = new Date().toISOString()
      await updateWorkOrder(order.id, {
        status: nextStatus,
        startedAt: order.startedAt || nowIso,
        linkedAttendanceId: order.linkedAttendanceId || activeShift?.id || null,
      })
      await createAuditLog({
        eventType: "Work Order Updated",
        description: `${profile.name} marked ${order.ticketNumber} as ${STATUS_STYLES[nextStatus].label}${activeShift ? " (linked to active shift)" : ""}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: `${order.ticketNumber} — ${STATUS_STYLES[nextStatus].label}`,
        description: activeShift
          ? "Work order status updated and linked to your active shift."
          : "Work order status updated.",
      })
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Update Failed",
        description: error instanceof Error ? error.message : "Could not update work order status.",
        variant: "destructive",
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleOpenCompleteModal = (order: WorkOrderRecord) => {
    setCompletingOrder(order)
    setCompletionNotes(order.completionNotes || "")
    setCompletionLat(order.completionLatitude ?? null)
    setCompletionLng(order.completionLongitude ?? null)
    setCompleteGpsError(null)
    setSelectedShiftId(order.linkedAttendanceId || activeShift?.id || "none")
    captureGps("complete", true)
  }

  const handleConfirmComplete = async () => {
    if (!completingOrder || !profile) return
    if (completionNotes.trim().length < 3) {
      toast({
        title: "Completion Summary Required",
        description: "Briefly describe the work completed or fault resolved before closing this ticket.",
        variant: "destructive",
      })
      return
    }

    setBusyId(completingOrder.id)
    try {
      const nowIso = new Date().toISOString()
      const resolvedShiftId =
        selectedShiftId && selectedShiftId !== "none" && selectedShiftId !== "auto"
          ? selectedShiftId
          : activeShift?.id || completingOrder.linkedAttendanceId || null

      await updateWorkOrder(completingOrder.id, {
        status: "completed",
        completionNotes: completionNotes.trim(),
        completionLatitude: completionLat,
        completionLongitude: completionLng,
        startedAt: completingOrder.startedAt || nowIso,
        completedAt: nowIso,
        linkedAttendanceId: resolvedShiftId,
      })

      await createAuditLog({
        eventType: "Work Order Completed",
        description: `${profile.name} completed ${completingOrder.ticketNumber} (${completingOrder.title}) at ${completingOrder.location}`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: `Work Order ${completingOrder.ticketNumber} Completed`,
        description:
          completionLat !== null
            ? "Completion notes, GPS pin, and shift link have been saved."
            : "Completion summary and shift link have been saved.",
      })
      setCompletingOrder(null)
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Completion Failed",
        description: error instanceof Error ? error.message : "Could not close work order.",
        variant: "destructive",
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleCancelOrder = async (order: WorkOrderRecord) => {
    if (!profile || !canCreate) return
    setBusyId(order.id)
    try {
      await updateWorkOrder(order.id, { status: "cancelled" })
      await createAuditLog({
        eventType: "Work Order Cancelled",
        description: `${profile.name} cancelled ${order.ticketNumber} (${order.title})`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})
      toast({
        title: `${order.ticketNumber} Cancelled`,
        description: "The work order has been closed as cancelled.",
      })
      await loadData()
      onChanged?.()
    } catch (error) {
      toast({
        title: "Action Failed",
        description: error instanceof Error ? error.message : "Could not cancel work order.",
        variant: "destructive",
      })
    } finally {
      setBusyId(null)
    }
  }

  const counts = useMemo(() => {
    let open = 0
    let assigned = 0
    let active = 0
    let completed = 0
    let urgent = 0
    for (const o of orders) {
      if (o.status === "assigned") {
        assigned++
        open++
      } else if (o.status === "en_route" || o.status === "in_progress") {
        active++
        open++
      } else if (o.status === "completed") {
        completed++
      }
      if ((o.priority === "critical" || o.priority === "high") && o.status !== "completed" && o.status !== "cancelled") {
        urgent++
      }
    }
    return { open, assigned, active, completed, urgent }
  }, [orders])

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return orders.filter((o) => {
      if (filterTab === "open" && (o.status === "completed" || o.status === "cancelled")) return false
      if (filterTab === "assigned" && o.status !== "assigned") return false
      if (filterTab === "in_progress" && o.status !== "en_route" && o.status !== "in_progress") return false
      if (filterTab === "completed" && o.status !== "completed") return false
      if (q) {
        const hay = [
          o.ticketNumber,
          o.title,
          o.category,
          o.location,
          o.assignedToName,
          o.department,
          o.description,
        ]
          .join(" ")
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [orders, filterTab, searchQuery])

  return (
    <div className="space-y-4">
      <Card className="border-slate-200 shadow-none">
        <CardHeader className="pb-4 border-b border-slate-100">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <CardTitle className="text-lg text-navy flex items-center gap-2">
                <Wrench className="h-5 w-5 text-steel-blue" />
                {mode === "employee"
                  ? "My Field Work Orders"
                  : mode === "admin"
                    ? "ECG Work Orders & Dispatch Tickets"
                    : `${scopedDept || "Field"} Work Orders & Dispatch`}
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                {mode === "employee"
                  ? "Track assigned field jobs, update dispatch progress, and link completions to your active shift and GPS."
                  : "Dispatch field job tickets to technicians, monitor live progress, and verify on-site completion GPS."}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={showDispatchMap ? "default" : "outline"}
                size="sm"
                onClick={() => setShowDispatchMap((prev) => !prev)}
                className={cn(showDispatchMap && "bg-[#4682B4] hover:bg-[#3A6D99] text-white")}
              >
                <MapIcon className="h-3.5 w-3.5 mr-1.5" />
                {showDispatchMap ? "Hide Dispatch Map" : "Dispatch Map"}
              </Button>
              <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              {canCreate && (
                <Button
                  size="sm"
                  className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                  onClick={handleOpenCreate}
                >
                  <Plus className="h-4 w-4 mr-1.5" />
                  Dispatch Work Order
                </Button>
              )}
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 mt-4 border-t border-slate-100">
            <button type="button" onClick={() => setFilterTab("open")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">Open Tickets</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-navy mt-0.5">{counts.open}</p>
            </button>
            <button type="button" onClick={() => setFilterTab("in_progress")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">
                En Route / Active
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-sky-700 mt-0.5">{counts.active}</p>
            </button>
            <button type="button" onClick={() => setFilterTab("open")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">High / Critical</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-0.5">{counts.urgent}</p>
            </button>
            <button type="button" onClick={() => setFilterTab("completed")} className="text-left group">
              <p className="text-xs text-muted-foreground group-hover:text-navy transition-colors">Completed Jobs</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-0.5">{counts.completed}</p>
            </button>
          </div>
        </CardHeader>

        <CardContent className="pt-4 space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(
                [
                  { id: "open", label: `Open (${counts.open})` },
                  { id: "assigned", label: `Assigned (${counts.assigned})` },
                  { id: "in_progress", label: `Active (${counts.active})` },
                  { id: "completed", label: `Completed (${counts.completed})` },
                  { id: "all", label: "All" },
                ] as { id: FilterTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={cn(
                    "px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap",
                    filterTab === tab.id ? "bg-white text-navy shadow-xs" : "text-slate-600 hover:text-slate-900",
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
                placeholder="Search ticket, site, technician..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          {/* Accra West OpenStreetMap Work Orders Dispatch Map */}
          {showDispatchMap && !loading && (() => {
            const mapPins: OsmMapPin[] = []
            for (const order of filteredOrders) {
              const hasCompGps =
                order.status === "completed" &&
                typeof order.completionLatitude === "number" &&
                typeof order.completionLongitude === "number"
              const hasSiteGps = typeof order.latitude === "number" && typeof order.longitude === "number"
              if (!hasCompGps && !hasSiteGps) continue

              const lat = hasCompGps ? (order.completionLatitude as number) : (order.latitude as number)
              const lng = hasCompGps ? (order.completionLongitude as number) : (order.longitude as number)
              const variant =
                order.status === "completed"
                  ? "start"
                  : order.priority === "critical" || order.priority === "high"
                    ? "emergency"
                    : "workorder"

              mapPins.push({
                id: `wo-${order.id}`,
                lat,
                lng,
                title: `${order.ticketNumber} · ${order.title}`,
                subtitle: `${order.location} · Assigned to ${order.assignedToName}`,
                detail: `${PRIORITY_STYLES[order.priority].label} Priority · ${STATUS_STYLES[order.status].label}`,
                timestamp: order.dueDate ? `Due ${order.dueDate}` : undefined,
                badgeText: order.status === "completed" ? "Completed" : order.category,
                variant,
              })
            }

            return (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="font-medium text-navy inline-flex items-center gap-1.5">
                    <MapIcon className="h-3.5 w-3.5 text-[#4682B4]" />
                    Accra West Dispatch Map ({mapPins.length} GPS-tagged ticket{mapPins.length === 1 ? "" : "s"})
                  </span>
                  <span className="text-[11px] text-slate-500">Free OpenStreetMap · Avenor HQ 500m Geofence</span>
                </div>
                <OsmMapView
                  pins={mapPins}
                  showHqGeofence={true}
                  height={240}
                  emptyMessage="No GPS-tagged work orders in this view yet. Pin GPS when dispatching or completing jobs."
                />
              </div>
            )
          })()}

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading work orders...
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="py-12 text-center rounded-lg border border-dashed border-slate-200">
              <Wrench className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2.5 text-sm font-medium text-navy">No matching work orders</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                {canCreate
                  ? "Click Dispatch Work Order above to assign a field ticket to a technician in your unit."
                  : "When your Department Head dispatches a field job to you, it will appear here for live status tracking."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((order) => {
                const prio = PRIORITY_STYLES[order.priority]
                const stat = STATUS_STYLES[order.status]
                const isAssignee = profile && order.assignedToId === profile.uid
                const isOpen = order.status !== "completed" && order.status !== "cancelled"
                const isBusy = busyId === order.id

                return (
                  <div
                    key={order.id}
                    className="rounded-lg border border-slate-200 bg-white p-4 space-y-3 hover:border-slate-300 transition-colors"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-steel-blue">
                            {order.ticketNumber}
                          </span>
                          <Badge variant="outline" className={cn("text-[11px]", prio.className)}>
                            {prio.label}
                          </Badge>
                          <Badge variant="outline" className={cn("text-[11px]", stat.className)}>
                            {stat.label}
                          </Badge>
                          <Badge variant="outline" className="text-[11px] text-slate-600">
                            {order.category}
                          </Badge>
                          {mode === "admin" && (
                            <Badge variant="outline" className="text-[11px] bg-slate-50">
                              {order.department}
                            </Badge>
                          )}
                        </div>

                        <h3 className="text-sm font-semibold text-navy">{order.title}</h3>
                        <p className="text-xs text-slate-600 leading-relaxed">{order.description}</p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-steel-blue shrink-0" />
                            <span className="font-medium text-navy">{order.location}</span>
                            {typeof order.latitude === "number" && typeof order.longitude === "number" && (
                              <a
                                href={getOsmExternalUrl(order.latitude, order.longitude)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 font-mono text-[11px] text-steel-blue hover:underline ml-1"
                              >
                                OpenStreetMap Pin <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </span>

                          <span className="inline-flex items-center gap-1">
                            <UserCheck className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                            Assigned to <strong className="text-navy">{order.assignedToName}</strong>
                            <span className="text-slate-400">· by {order.assignedByName}</span>
                          </span>

                          {order.dueDate && (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                              <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              Due {order.dueDate}
                            </span>
                          )}

                          {order.linkedAttendanceId && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                              <Link2 className="h-3 w-3 shrink-0" />
                              Linked to Shift
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {isAssignee && order.status === "assigned" && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => void handleQuickProgress(order, "en_route")}
                            className="border-sky-300 text-sky-800 hover:bg-sky-50"
                          >
                            <Truck className="h-3.5 w-3.5 mr-1.5" />
                            En Route
                          </Button>
                        )}
                        {isAssignee && (order.status === "assigned" || order.status === "en_route") && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => void handleQuickProgress(order, "in_progress")}
                            className="border-amber-300 text-amber-900 hover:bg-amber-50"
                          >
                            <Play className="h-3.5 w-3.5 mr-1.5" />
                            Start Job
                          </Button>
                        )}
                        {isAssignee && isOpen && (
                          <Button
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleOpenCompleteModal(order)}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                            Complete Job
                          </Button>
                        )}
                        {canCreate && isOpen && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            onClick={() => void handleCancelOrder(order)}
                            className="text-red-600 hover:text-red-700 hover:bg-red-50"
                          >
                            <XCircle className="h-3.5 w-3.5 mr-1" />
                            Cancel
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Completion Proof Strip */}
                    {order.status === "completed" && (
                      <div className="rounded-md border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-2.5 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-emerald-900 inline-flex items-center gap-1.5">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                            Completed {formatShortDateTime(order.completedAt)}
                          </span>
                          {typeof order.completionLatitude === "number" &&
                            typeof order.completionLongitude === "number" && (
                              <a
                                href={getOsmExternalUrl(order.completionLatitude, order.completionLongitude)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-800 hover:underline"
                              >
                                <Navigation className="h-3 w-3" />
                                {order.completionLatitude.toFixed(5)}, {order.completionLongitude.toFixed(5)} (OSM)
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                        </div>
                        {order.completionNotes && (
                          <p className="text-slate-700">
                            <span className="font-medium text-navy">Field Report:</span> {order.completionNotes}
                          </p>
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

      {/* Dispatch New Work Order Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-navy flex items-center gap-2">
              <Wrench className="h-4 w-4 text-steel-blue" />
              Dispatch Field Work Order
            </DialogTitle>
            <DialogDescription>
              Assign a field job ticket to a technician. They can progress status, pin on-site GPS, and link it to
              their shift.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-1">
            {assignableStaff.length === 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  No active field employees found in {mode === "supervisor" ? scopedDept : "field departments"}. Add
                  staff to this department first in User Management.
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="woTitle" className="text-xs font-medium">
                Work Order Title
              </Label>
              <Input
                id="woTitle"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Feeder 4 Transformer Fault Restoration"
                className="h-9 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Job Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WORK_ORDER_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Priority</Label>
                <Select value={priority} onValueChange={(v) => setPriority(v as WorkOrderPriority)}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="critical">Critical / Emergency</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Assign Technician</Label>
                <Select value={assignedToId} onValueChange={setAssignedToId}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select staff member" />
                  </SelectTrigger>
                  <SelectContent>
                    {assignableStaff.map((staff) => (
                      <SelectItem key={staff.uid || staff.id} value={staff.uid || staff.id}>
                        {staff.name} ({staff.jobTitle || staff.department})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="woDueDate" className="text-xs font-medium">
                  Target Completion Date
                </Label>
                <Input
                  id="woDueDate"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="h-9 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="woLocation" className="text-xs font-medium">
                  Field Site / Substation / Area
                </Label>
                <Input
                  id="woLocation"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g., Odorkor Market Substation"
                  className="h-9 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Site GPS Pin (Optional)</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => captureGps("create")}
                  disabled={capturingCreateGps}
                  className="h-9 w-full font-normal text-xs"
                >
                  {capturingCreateGps ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Navigation className="mr-1.5 h-3.5 w-3.5 text-steel-blue" />
                  )}
                  {targetLat !== null && targetLng !== null
                    ? `${targetLat.toFixed(4)}, ${targetLng.toFixed(4)}`
                    : "Pin Current GPS"}
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>
                  {createOsmPlace && !createOsmPlace.fallback
                    ? `Pinned Area: ${createOsmPlace.label}`
                    : "Click anywhere on the Accra West map to drop a site pin"}
                </span>
                {createOsmPlace && !createOsmPlace.fallback && location !== createOsmPlace.label && (
                  <button
                    type="button"
                    onClick={() => setLocation(createOsmPlace.label)}
                    className="font-medium text-steel-blue hover:underline"
                  >
                    Use as site name
                  </button>
                )}
              </div>
              <OsmMapView
                pins={
                  targetLat !== null && targetLng !== null
                    ? [
                        {
                          id: "wo-create-pin",
                          lat: targetLat,
                          lng: targetLng,
                          title: title.trim() || "New Work Order Site",
                          subtitle: createOsmPlace?.label || location.trim() || "Selected GPS Site",
                          variant: priority === "critical" || priority === "high" ? "emergency" : "workorder",
                        },
                      ]
                    : []
                }
                showHqGeofence={true}
                height={155}
                showLegend={false}
                onPickLocation={(lat, lng) => {
                  setTargetLat(lat)
                  setTargetLng(lng)
                  void reverseGeocodeCoords(lat, lng).then((place) => {
                    if (place && !place.fallback) {
                      setLocation((prev) => (!prev.trim() ? place.label : prev))
                    }
                  })
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="woDesc" className="text-xs font-medium">
                Scope of Work &amp; Safety Instructions
              </Label>
              <Textarea
                id="woDesc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe feeder/meter reference, required tools, or customer fault details..."
                className="text-sm"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-steel-blue hover:bg-steel-blue/90 text-white"
              onClick={() => void handleCreateOrder()}
              disabled={creating || assignableStaff.length === 0}
            >
              {creating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Dispatching...
                </>
              ) : (
                "Dispatch Ticket"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Complete Work Order Dialog (Field Employee) */}
      <Dialog open={Boolean(completingOrder)} onOpenChange={(open) => !open && setCompletingOrder(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-navy flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Complete {completingOrder?.ticketNumber}
            </DialogTitle>
            <DialogDescription>
              Log your field completion report, on-site GPS coordinates, and shift linkage for supervisor verification.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-1">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <p className="font-semibold text-navy">{completingOrder?.title}</p>
              <p className="text-slate-600 mt-0.5">{completingOrder?.location}</p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Link to Attendance Shift</Label>
              <Select value={selectedShiftId} onValueChange={setSelectedShiftId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Select shift to link" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No shift linked</SelectItem>
                  {myShifts.slice(0, 8).map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.date} · {s.status !== "out" ? "Active Shift" : "Completed"} ·{" "}
                      {s.location || "Avenor Office"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">On-Site Completion GPS</Label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => captureGps("complete")}
                  disabled={capturingCompleteGps}
                  className="h-9 flex-1 font-normal text-xs"
                >
                  {capturingCompleteGps ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Navigation className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                  )}
                  {capturingCompleteGps
                    ? "Acquiring GPS..."
                    : completionLat !== null && completionLng !== null
                      ? `${completionLat.toFixed(5)}, ${completionLng.toFixed(5)}`
                      : "Capture Completion GPS"}
                </Button>
                {completionLat !== null && completionLng !== null && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                )}
              </div>
              {completeGpsError && <p className="text-[11px] text-amber-700">{completeGpsError}</p>}
              {completionLat !== null && completionLng !== null && (
                <div className="space-y-1.5 pt-1">
                  {completeOsmPlace && !completeOsmPlace.fallback && (
                    <p className="text-[11px] font-medium text-emerald-700">
                      OSM Area: {completeOsmPlace.label}
                    </p>
                  )}
                  <OsmMapView
                    pins={[
                      {
                        id: "wo-complete-pin",
                        lat: completionLat,
                        lng: completionLng,
                        title: completingOrder?.ticketNumber || "Completion GPS Pin",
                        subtitle:
                          completeOsmPlace && !completeOsmPlace.fallback
                            ? completeOsmPlace.label
                            : completingOrder?.location || "Field Completion Site",
                        variant: "start",
                      },
                    ]}
                    showHqGeofence={true}
                    height={145}
                    showLegend={false}
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="woCompletionNotes" className="text-xs font-medium">
                Field Completion Report
              </Label>
              <Textarea
                id="woCompletionNotes"
                rows={3}
                value={completionNotes}
                onChange={(e) => setCompletionNotes(e.target.value)}
                placeholder="e.g., Replaced blown 11kV fuse, tested voltage output, power restored to Odorkor Feeder 4."
                className="text-sm"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCompletingOrder(null)}
              disabled={Boolean(busyId)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={() => void handleConfirmComplete()}
              disabled={Boolean(busyId)}
            >
              {busyId ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                "Confirm Completion"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
