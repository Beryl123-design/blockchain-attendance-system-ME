"use client"

import { useState, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { toast } from "@/components/ui/use-toast"
import {
  LayoutDashboard,
  Users,
  Calendar,
  FileText,
  Settings,
  LogOut,
  History,
  UserIcon,
  AlertTriangle,
  RefreshCw,
  Eye,
  Save,
  MapPin,
  Compass,
  CheckCircle2,
  XCircle,
  Briefcase,
  Zap,
  Clock,
  DollarSign,
  ShieldCheck,
  ExternalLink,
  Loader2,
  ArrowRightLeft,
  Wrench,
  Receipt,
  HardHat,
  Laptop,
  FileWarning,
  ClipboardList,
  CalendarRange,
} from "lucide-react"
import { TimeTracking } from "@/components/time-tracking"
import { AttendanceHistory } from "@/components/attendance-history"
import { RecentShiftsStrip } from "@/components/recent-shifts-strip"
import { LeaveManagement } from "@/components/leave-management"
import { LeaveForm } from "@/components/leave-form"
import { SupervisorFieldInspector } from "@/components/supervisor-field-inspector"
import { AttendanceReport } from "@/components/attendance-report"
import { PayrollManagement } from "@/components/payroll-management"
import { BlockchainLedgerCard } from "@/components/blockchain-ledger-card"
import { UserProfile } from "@/components/user-profile"
import { ReportIssueForm } from "@/components/report-issue-form"
import { IssuesList } from "@/components/issues-list"
import { NotificationsPanel } from "@/components/notifications-panel"
import { PWAInstallButton } from "@/components/pwa-install-button"
import { CybersecurityAwareness } from "@/components/cybersecurity-awareness"
import { WorkOrdersPanel } from "@/components/work-orders-panel"
import { ExpenseClaimsPanel } from "@/components/expense-claims-panel"
import { SafetyChecklistsPanel } from "@/components/safety-checklists-panel"
import { ITRequestsPanel } from "@/components/it-requests-panel"
import { AuditExceptionsPanel } from "@/components/audit-exceptions-panel"
import { OfficeRequisitionsPanel, ShiftRosterPanel } from "@/components/office-operations-panel"
import { useAuth } from "@/components/auth-provider"
import {
  getUsers,
  getAttendanceRecords,
  getLeaveApplications,
  getIssues,
  getPayrolls,
  getWorkOrders,
  getExpenseClaims,
  getSafetyChecklists,
  getITRequests,
  getAuditExceptions,
  getOfficeRequisitions,
  verifyAttendanceRecord,
  reviewAttendanceApproval,
  getAuditLogs,
  getSettings,
  saveSettings,
  createAuditLog,
  type AppUser,
  type AttendanceRecord,
  type LeaveApplication,
  type IssueRecord,
  type PayrollRecord,
  type WorkOrderRecord,
  type ExpenseClaimRecord,
  type SafetyChecklistRecord,
  type ITRequestRecord,
  type AuditExceptionRecord,
  type OfficeRequisitionRecord,
  type AuditLogRecord,
} from "@/lib/api-client"
import {
  departmentsMatch,
  getDepartmentDashboardProfile,
  getReportingSuperiorLabel,
  isUnassignedDepartment,
  normalizeDepartmentName,
} from "@/lib/departments"

interface SupervisorSettings {
  emailNotifications: boolean
  teamAlerts: boolean
  leaveNotifications: boolean
}

const DEFAULT_SUPERVISOR_SETTINGS: SupervisorSettings = {
  emailNotifications: true,
  teamAlerts: true,
  leaveNotifications: true,
}

function formatShiftTime(iso: string | null | undefined): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

export function SupervisorDashboard() {
  const { profile, signOutUser, setSelectedUserDetail } = useAuth()
  const [activeTab, setActiveTab] = useState("dashboard")
  const [selectedInspectorShiftId, setSelectedInspectorShiftId] = useState<string | null>(null)
  const [allUsersList, setAllUsersList] = useState<AppUser[]>([])
  const [teamMembers, setTeamMembers] = useState<AppUser[]>([])
  const [todayTeamAttendance, setTodayTeamAttendance] = useState<AttendanceRecord[]>([])
  const [allAttendanceRecords, setAllAttendanceRecords] = useState<AttendanceRecord[]>([])
  const [myAttendanceRecords, setMyAttendanceRecords] = useState<AttendanceRecord[]>([])
  const [pendingFieldShifts, setPendingFieldShifts] = useState<AttendanceRecord[]>([])
  const [pendingTeamLeavesCount, setPendingTeamLeavesCount] = useState(0)
  const [openIssuesCount, setOpenIssuesCount] = useState(0)
  const [openWorkOrdersCount, setOpenWorkOrdersCount] = useState(0)
  const [pendingClaimsCount, setPendingClaimsCount] = useState(0)
  const [pendingClaimsTotalGhs, setPendingClaimsTotalGhs] = useState(0)
  const [flaggedSafetyCount, setFlaggedSafetyCount] = useState(0)
  const [pendingITRequestsCount, setPendingITRequestsCount] = useState(0)
  const [openAuditExceptionsCount, setOpenAuditExceptionsCount] = useState(0)
  const [remediationAuditCount, setRemediationAuditCount] = useState(0)
  const [pendingRequisitionsCount, setPendingRequisitionsCount] = useState(0)
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([])
  const [recentActivities, setRecentActivities] = useState<AuditLogRecord[]>([])
  const [settings, setSettings] = useState<SupervisorSettings>(DEFAULT_SUPERVISOR_SETTINGS)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isSavingSettings, setIsSavingSettings] = useState(false)
  const [quickReviewId, setQuickReviewId] = useState<string | null>(null)
  const [verifyingId, setVerifyingId] = useState<string | null>(null)
  const [verifiedMap, setVerifiedMap] = useState<Record<string, { verified: boolean; anchoredOnChain: boolean }>>({})

  const today = new Date().toISOString().split("T")[0]
  const currentMonth = today.slice(0, 7)

  const userName = profile?.name || "Department Head"
  const userEmail = profile?.email || ""
  const userDepartment = normalizeDepartmentName(profile?.department) || "Engineering"
  const deptProfile = getDepartmentDashboardProfile(userDepartment)

  const loadData = useCallback(async () => {
    if (!profile) return
    setIsRefreshing(true)
    try {
      const [
        allUsers,
        attRes,
        allAttRes,
        leavesRes,
        issuesRes,
        payrollList,
        workOrdersList,
        expenseClaimsList,
        safetyList,
        itRequestsList,
        auditExceptionsList,
        requisitionsList,
        logs,
        savedSettings,
      ] = await Promise.all([
        getUsers(profile),
        getAttendanceRecords({ allUsers: true, date: today }),
        getAttendanceRecords({ allUsers: true }),
        getLeaveApplications({ allUsers: true }).catch(() => ({ applications: [] as LeaveApplication[] })),
        getIssues({ allUsers: true }).catch(() => ({ issues: [] as IssueRecord[] })),
        deptProfile.showPayrollReview || deptProfile.showIntegrityAudit
          ? getPayrolls().catch(() => [] as PayrollRecord[])
          : Promise.resolve([] as PayrollRecord[]),
        deptProfile.showWorkOrders
          ? getWorkOrders({ allUsers: true }).catch(() => [] as WorkOrderRecord[])
          : Promise.resolve([] as WorkOrderRecord[]),
        deptProfile.showExpenseClaimsApproval
          ? getExpenseClaims({ allUsers: true }).catch(() => [] as ExpenseClaimRecord[])
          : Promise.resolve([] as ExpenseClaimRecord[]),
        deptProfile.showSafetyChecklists
          ? getSafetyChecklists({ allUsers: true }).catch(() => [] as SafetyChecklistRecord[])
          : Promise.resolve([] as SafetyChecklistRecord[]),
        deptProfile.showITRequestsQueue
          ? getITRequests({ allUsers: true }).catch(() => [] as ITRequestRecord[])
          : Promise.resolve([] as ITRequestRecord[]),
        deptProfile.showAuditExceptions
          ? getAuditExceptions().catch(() => [] as AuditExceptionRecord[])
          : Promise.resolve([] as AuditExceptionRecord[]),
        deptProfile.showRequisitionsQueue
          ? getOfficeRequisitions({ allUsers: true }).catch(() => [] as OfficeRequisitionRecord[])
          : Promise.resolve([] as OfficeRequisitionRecord[]),
        getAuditLogs({ allUsers: true, max: 40 }),
        getSettings<SupervisorSettings>(`user_${profile.uid}`, DEFAULT_SUPERVISOR_SETTINGS),
      ])

      const userById = new Map<string, AppUser>()
      for (const u of allUsers) {
        userById.set(u.uid, u)
        userById.set(u.id, u)
      }

      const supervisorDept = normalizeDepartmentName(profile.department)

      // Strict departmental RBAC: a department head manages non-admin, non-HR employees in their own department.
      const deptTeam = allUsers.filter((u) => {
        if (u.uid === profile.uid || u.id === profile.id) return false
        if (u.role !== "employee") return false
        return departmentsMatch(u.department, supervisorDept)
      })

      const teamIdSet = new Set<string>()
      const teamEmailSet = new Set<string>()
      for (const member of deptTeam) {
        teamIdSet.add(member.uid)
        teamIdSet.add(member.id)
        teamEmailSet.add(member.email.toLowerCase())
      }

      const syncedAllAttendance = allAttRes.records.map((r) => {
        const member = userById.get(r.userId)
        const liveDept = normalizeDepartmentName(member?.department || r.department) || r.department
        return liveDept !== r.department ? { ...r, department: liveDept } : r
      })

      setAllUsersList(allUsers)
      setTeamMembers(deptTeam)
      setAllAttendanceRecords(syncedAllAttendance)
      setTodayTeamAttendance(attRes.records.filter((r) => teamIdSet.has(r.userId)))
      setMyAttendanceRecords(
        syncedAllAttendance.filter((r) => r.userId === profile.uid || r.userId === profile.id),
      )

      // Pending field shifts (for Field Ops departments & HSE compliance)
      if (deptProfile.showFieldInspector) {
        const pendingShifts = syncedAllAttendance.filter((r) => {
          if (!(Boolean(r.checkOut) || r.status === "out")) return false
          if (r.approvalStatus !== "pending") return false
          if (r.userId === profile.uid || r.userId === profile.id) return false
          const member = userById.get(r.userId)
          if (member && (member.role === "admin" || member.role === "hr")) return false

          if (deptProfile.fieldInspectorCrossDepartment) return true
          const effectiveDept = normalizeDepartmentName(member?.department || r.department)
          return departmentsMatch(effectiveDept, supervisorDept) || isUnassignedDepartment(effectiveDept)
        })
        setPendingFieldShifts(pendingShifts)
      } else {
        setPendingFieldShifts([])
      }

      // Pending leaves in this department
      const pendingLeaves = leavesRes.applications.filter((lv) => {
        if (lv.status !== "pending") return false
        if (lv.userId === profile.uid || lv.userId === profile.id) return false
        const member = userById.get(lv.userId)
        if (member && (member.role === "admin" || member.role === "hr")) return false
        const effectiveDept = normalizeDepartmentName(member?.department || lv.department)
        return departmentsMatch(effectiveDept, supervisorDept)
      })
      setPendingTeamLeavesCount(pendingLeaves.length)

      // Open issues routed to this leadership role
      const openIssues = issuesRes.issues.filter((iss) => {
        if (iss.status === "solved" || iss.status === "closed") return false
        const reporter = userById.get(iss.reporterId)
        const effectiveDept = normalizeDepartmentName(reporter?.department || iss.department)
        if (deptProfile.kind === "hse") {
          return iss.routingTarget === "hse" || departmentsMatch(effectiveDept, supervisorDept)
        }
        if (deptProfile.kind === "it_ops") {
          return iss.routingTarget === "admin" || Boolean(iss.escalated) || departmentsMatch(effectiveDept, supervisorDept)
        }
        return departmentsMatch(effectiveDept, supervisorDept) && iss.routingTarget === "department" && !iss.escalated
      })
      setOpenIssuesCount(openIssues.length)
      setPayrolls(payrollList)

      // Open Work Orders for Field Ops departments
      if (deptProfile.showWorkOrders) {
        const deptOpenOrders = workOrdersList.filter(
          (wo) =>
            departmentsMatch(wo.department, supervisorDept) &&
            wo.status !== "completed" &&
            wo.status !== "cancelled",
        )
        setOpenWorkOrdersCount(deptOpenOrders.length)
      } else {
        setOpenWorkOrdersCount(0)
      }

      // Pending Allowance & Expense Claims for Finance / Internal Audit
      if (deptProfile.showExpenseClaimsApproval) {
        const pendingClaims = expenseClaimsList.filter((cl) => cl.status === "pending")
        setPendingClaimsCount(pendingClaims.length)
        setPendingClaimsTotalGhs(
          Math.round(pendingClaims.reduce((sum, cl) => sum + (Number(cl.amount) || 0), 0) * 100) / 100,
        )
      } else {
        setPendingClaimsCount(0)
        setPendingClaimsTotalGhs(0)
      }

      // Safety & PPE Checklists needing HSE or Department review
      if (deptProfile.showSafetyChecklists) {
        const scopedSafety = deptProfile.safetyChecklistsCrossDepartment
          ? safetyList
          : safetyList.filter((sc) => departmentsMatch(sc.department, supervisorDept))
        setFlaggedSafetyCount(
          scopedSafety.filter(
            (sc) => sc.status === "submitted" || sc.status === "action_required" || (sc.incidentFlag && sc.status !== "closed"),
          ).length,
        )
      } else {
        setFlaggedSafetyCount(0)
      }

      // IT Equipment / Asset & Access Requests queue
      if (deptProfile.showITRequestsQueue) {
        setPendingITRequestsCount(
          itRequestsList.filter((r) => r.status === "pending" || r.status === "in_progress").length,
        )
      } else {
        setPendingITRequestsCount(0)
      }

      // Audit Exceptions (all for Internal Audit; targeted department for other heads)
      if (deptProfile.showAuditExceptions) {
        const scopedAudit = deptProfile.isAuditIssuer
          ? auditExceptionsList
          : auditExceptionsList.filter((ex) => departmentsMatch(ex.targetDepartment, supervisorDept))
        setOpenAuditExceptionsCount(scopedAudit.filter((ex) => ex.status !== "closed").length)
        setRemediationAuditCount(scopedAudit.filter((ex) => ex.status === "remediation_submitted").length)
      } else {
        setOpenAuditExceptionsCount(0)
        setRemediationAuditCount(0)
      }

      // Departmental Requisitions queue for Office Ops units
      if (deptProfile.showRequisitionsQueue) {
        setPendingRequisitionsCount(requisitionsList.filter((req) => req.status === "pending").length)
      } else {
        setPendingRequisitionsCount(0)
      }

      // Audit activity feed (system-wide read-only for Internal Audit; strictly department-scoped for other heads)
      if (deptProfile.crossDepartmentActivity) {
        setRecentActivities(logs.slice(0, 20))
      } else {
        const myEmail = profile.email.toLowerCase()
        const scopedLogs = logs.filter((log) => {
          const logEmail = (log.userEmail || "").toLowerCase()
          if (teamIdSet.has(log.userId) || (logEmail && teamEmailSet.has(logEmail))) {
            return true
          }
          if (log.userId === profile.uid || log.userId === profile.id || (logEmail && logEmail === myEmail)) {
            return true
          }
          return false
        })
        setRecentActivities(scopedLogs.slice(0, 15))
      }

      setSettings(savedSettings)
    } catch (error) {
      console.error("Failed to load department leadership dashboard data:", error)
      toast({
        title: "Sync Error",
        description: "Unable to load live department metrics.",
        variant: "destructive",
      })
    } finally {
      setIsRefreshing(false)
    }
  }, [
    profile,
    today,
    deptProfile.kind,
    deptProfile.showFieldInspector,
    deptProfile.fieldInspectorCrossDepartment,
    deptProfile.showPayrollReview,
    deptProfile.showWorkOrders,
    deptProfile.showExpenseClaimsApproval,
    deptProfile.showSafetyChecklists,
    deptProfile.safetyChecklistsCrossDepartment,
    deptProfile.showITRequestsQueue,
    deptProfile.showAuditExceptions,
    deptProfile.isAuditIssuer,
    deptProfile.showRequisitionsQueue,
    deptProfile.showIntegrityAudit,
    deptProfile.crossDepartmentIssues,
    deptProfile.crossDepartmentActivity,
  ])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleSignOut = async () => {
    if (profile) {
      await createAuditLog({
        eventType: "Logout",
        description: `${profile.name} signed out of the ${userDepartment} leadership portal`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})
    }
    await signOutUser()
    if (typeof window !== "undefined") {
      window.location.replace("/")
    }
  }

  const handleViewMemberDetails = (member: AppUser) => {
    setSelectedUserDetail(member)
    if (typeof window !== "undefined") {
      window.location.assign(`/user-details?id=${encodeURIComponent(member.id)}`)
    }
  }

  const handleOpenInInspector = (recordId: string) => {
    setSelectedInspectorShiftId(recordId)
    setActiveTab("callouts")
  }

  const handleQuickFieldDecision = async (record: AttendanceRecord, decision: "approved" | "rejected") => {
    if (!profile) return
    setQuickReviewId(record.id)
    try {
      const categoryLabel =
        record.dutyMode === "emergency_callout" || record.status === "emergency"
          ? "Emergency Call-Out"
          : "Field Work"
      const comment =
        decision === "approved"
          ? `${categoryLabel} approved from ${userDepartment} leadership dashboard`
          : `${categoryLabel} dismissed from ${userDepartment} leadership dashboard`

      await reviewAttendanceApproval(record.id, decision, comment, profile.name)
      await createAuditLog({
        eventType: `${categoryLabel} Inspection`,
        description: `${profile.name} ${decision} ${categoryLabel.toLowerCase()} shift for ${record.userName} (${record.date})`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})

      toast({
        title: decision === "approved" ? "Field Shift Approved" : "Field Shift Dismissed",
        description: `${record.userName}'s field shift on ${record.date} has been marked ${decision}.`,
      })
      await loadData()
    } catch (error) {
      toast({
        title: "Review Failed",
        description: error instanceof Error ? error.message : "Could not update shift approval status.",
        variant: "destructive",
      })
    } finally {
      setQuickReviewId(null)
    }
  }

  const handleVerifyRecord = async (recordId: string) => {
    setVerifyingId(recordId)
    try {
      const res = await verifyAttendanceRecord(recordId)
      setVerifiedMap((prev) => ({
        ...prev,
        [recordId]: { verified: res.verified, anchoredOnChain: Boolean(res.anchoredOnChain) },
      }))
      toast({
        title: res.anchoredOnChain
          ? "Verified on Ethereum Sepolia"
          : res.verified
            ? "SHA-256 Hash Verified"
            : "Integrity Mismatch",
        description: res.anchoredOnChain
          ? "Attendance hash confirmed on the Sepolia AttendanceRegistry contract."
          : res.verified
            ? "Cryptographic SHA-256 record hash is intact."
            : "The attendance hash did not match the stored payload.",
        variant: res.verified ? "default" : "destructive",
      })
    } catch (error) {
      toast({
        title: "Verification Failed",
        description: error instanceof Error ? error.message : "Could not verify attendance hash.",
        variant: "destructive",
      })
    } finally {
      setVerifyingId(null)
    }
  }

  const handleSaveSettings = async () => {
    if (!profile) return
    setIsSavingSettings(true)
    try {
      await saveSettings(`user_${profile.uid}`, "user", settings)
      await createAuditLog({
        eventType: "Settings Updated",
        description: `${profile.name} updated ${userDepartment} leadership preferences`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      })
      toast({
        title: "Settings Saved",
        description: "Your preferences have been updated.",
      })
    } catch (error: any) {
      toast({
        title: "Failed to Save",
        description: error?.message || "Could not save preferences.",
        variant: "destructive",
      })
    } finally {
      setIsSavingSettings(false)
    }
  }

  const attendanceByUserId = new Map<string, AttendanceRecord>()
  todayTeamAttendance.forEach((rec) => {
    attendanceByUserId.set(rec.userId, rec)
  })

  const presentTeamCount = teamMembers.filter(
    (m) => attendanceByUserId.has(m.uid) || attendanceByUserId.has(m.id),
  ).length

  const pendingCalloutsCount = pendingFieldShifts.length
  const monthlyOvertimeHours = Math.round(
    allAttendanceRecords
      .filter((r) => r.date.startsWith(currentMonth))
      .reduce((sum, r) => sum + (r.overtime || 0), 0) / 3600,
  )
  const hashedAttendanceCount = allAttendanceRecords.filter((r) => Boolean(r.blockchainHash)).length
  const onChainAnchoredCount = allAttendanceRecords.filter((r) => Boolean(r.txHash)).length
  const latestPayroll = payrolls[0] || null

  const reportAllowedUserIds = [
    ...teamMembers.flatMap((m) => [m.uid, m.id]),
    ...(profile ? [profile.uid, profile.id] : []),
  ]

  // Build department-tailored sidebar navigation
  const navItems: { id: string; label: string; icon: typeof LayoutDashboard }[] = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "team", label: "My Team", icon: Users },
  ]

  if (deptProfile.showFieldInspector) {
    navItems.push({
      id: "callouts",
      label:
        deptProfile.kind === "hse"
          ? pendingCalloutsCount > 0
            ? `Field Compliance (${pendingCalloutsCount})`
            : "Field Compliance"
          : pendingCalloutsCount > 0
            ? `Field GPS Inspector (${pendingCalloutsCount})`
            : "Field GPS Inspector",
      icon: Compass,
    })
  }

  if (deptProfile.showWorkOrders) {
    navItems.push({
      id: "work-orders",
      label: openWorkOrdersCount > 0 ? `Work Orders (${openWorkOrdersCount})` : "Work Orders",
      icon: Wrench,
    })
  }

  if (deptProfile.showSafetyChecklists) {
    navItems.push({
      id: "safety",
      label: deptProfile.safetyChecklistsCrossDepartment
        ? flaggedSafetyCount > 0
          ? `Safety & PPE (${flaggedSafetyCount})`
          : "Safety & PPE Queue"
        : flaggedSafetyCount > 0
          ? `Safety & PPE (${flaggedSafetyCount})`
          : "Safety & PPE",
      icon: HardHat,
    })
  }

  if (deptProfile.showITRequestsQueue) {
    navItems.push({
      id: "it-requests",
      label: pendingITRequestsCount > 0 ? `IT Assets & Access (${pendingITRequestsCount})` : "IT Assets & Access",
      icon: Laptop,
    })
  }

  if (deptProfile.showAuditExceptions) {
    navItems.push({
      id: "audit",
      label: deptProfile.isAuditIssuer
        ? openAuditExceptionsCount > 0
          ? `Audit Exceptions (${openAuditExceptionsCount})`
          : "Audit Exceptions"
        : openAuditExceptionsCount > 0
          ? `Audit Findings (${openAuditExceptionsCount})`
          : "Audit Findings",
      icon: FileWarning,
    })
  }

  if (deptProfile.showPayrollReview) {
    navItems.push({
      id: "payroll",
      label: "Payroll & Overtime",
      icon: DollarSign,
    })
  }

  if (deptProfile.showExpenseClaimsApproval) {
    navItems.push({
      id: "claims",
      label: deptProfile.expenseClaimsReadOnly
        ? "Claims Audit"
        : pendingClaimsCount > 0
          ? `Allowance Claims (${pendingClaimsCount})`
          : "Allowance Claims",
      icon: Receipt,
    })
  } else {
    navItems.push({
      id: "my-claims",
      label: "My Claims",
      icon: Receipt,
    })
  }

  if (deptProfile.showRequisitionsQueue) {
    navItems.push({
      id: "requisitions",
      label: pendingRequisitionsCount > 0 ? `Requisitions (${pendingRequisitionsCount})` : "Requisitions",
      icon: ClipboardList,
    })
  } else {
    navItems.push({
      id: "my-requisitions",
      label: "Requisitions",
      icon: ClipboardList,
    })
  }

  if (deptProfile.showShiftRoster) {
    navItems.push({
      id: "roster",
      label: "Shift Roster",
      icon: CalendarRange,
    })
  }

  if (!deptProfile.showITRequestsQueue) {
    navItems.push({
      id: "my-it-requests",
      label: "IT Requests",
      icon: Laptop,
    })
  }

  if (deptProfile.showBlockchainLedger) {
    navItems.push({
      id: "blockchain",
      label: deptProfile.showIntegrityAudit ? "Blockchain & Audit" : "System & Blockchain",
      icon: ShieldCheck,
    })
  }

  navItems.push(
    {
      id: "leave",
      label: pendingTeamLeavesCount > 0 ? `Leave Approvals (${pendingTeamLeavesCount})` : "Leave Approvals",
      icon: Calendar,
    },
    {
      id: "reports",
      label: deptProfile.crossDepartmentReports ? "Attendance Audits" : "Department Reports",
      icon: FileText,
    },
    {
      id: "issues",
      label:
        deptProfile.kind === "hse"
          ? openIssuesCount > 0
            ? `Safety & Incidents (${openIssuesCount})`
            : "Safety & Incidents"
          : deptProfile.kind === "it_ops"
            ? "IT Support Issues"
            : "Team Issues",
      icon: AlertTriangle,
    },
    { id: "history", label: "My Attendance", icon: History },
    { id: "profile", label: "Profile", icon: UserIcon },
    { id: "settings", label: "Settings", icon: Settings },
  )

  const unitTypeCaption =
    deptProfile.kind === "field_ops"
      ? "Field & Grid Leadership"
      : deptProfile.kind === "finance"
        ? "Finance & Payroll Oversight"
        : deptProfile.kind === "hse"
          ? "Safety & Compliance Oversight"
          : deptProfile.kind === "internal_audit"
            ? "Audit, Compliance & Integrity"
            : deptProfile.kind === "it_ops"
              ? "IT Operations Leadership"
              : "Department Leadership"

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r hidden md:flex flex-col">
        <div className="p-6 border-b">
          <div className="flex items-center space-x-3">
            <Avatar className="h-10 w-10 bg-steel-blue text-white">
              <AvatarFallback className="bg-steel-blue text-white">
                {userName
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="font-semibold text-sm truncate">{userName}</p>
              <p className="text-xs text-muted-foreground truncate">{userEmail}</p>
              <Badge variant="outline" className="mt-1 text-[10px] bg-blue-50 text-steel-blue">
                {deptProfile.badgeLabel}
              </Badge>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-muted-foreground leading-snug">
            Reports to: <strong className="text-navy">{getReportingSuperiorLabel(profile?.role || "supervisor", userDepartment)}</strong>
          </p>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <Button
                key={item.id}
                variant={activeTab === item.id ? "default" : "ghost"}
                className={`w-full justify-start ${
                  activeTab === item.id ? "bg-steel-blue hover:bg-steel-blue/90 text-white" : ""
                }`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon className="mr-2 h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Button>
            )
          })}
        </nav>

        <div className="p-4 border-t">
          <Button
            variant="outline"
            className="w-full justify-start text-red-600 hover:text-red-700"
            onClick={handleSignOut}
          >
            <LogOut className="mr-2 h-4 w-4" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b px-6 py-4 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-steel-blue">
              {navItems.find((i) => i.id === activeTab)?.label || `${userDepartment} Dashboard`}
            </h1>
            <p className="text-sm text-muted-foreground">{deptProfile.subtitle}</p>
          </div>
          <div className="flex items-center space-x-2 sm:space-x-3">
            <PWAInstallButton variant="header" />
            <Button variant="outline" size="sm" onClick={loadData} disabled={isRefreshing}>
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <NotificationsPanel
              onNavigate={(category) => {
                if (category === "field" && deptProfile.showFieldInspector) setActiveTab("callouts")
                else if (category === "leave") setActiveTab("leave")
                else setActiveTab("issues")
              }}
            />
            <Button variant="ghost" size="sm" className="md:hidden text-red-600" onClick={handleSignOut}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="md:hidden flex overflow-x-auto bg-white border-b px-4 py-2 gap-2">
          {navItems.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={activeTab === item.id ? "default" : "outline"}
              className={activeTab === item.id ? "bg-steel-blue text-white shrink-0" : "shrink-0"}
              onClick={() => setActiveTab(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>

        <main className="flex-1 p-6 space-y-6">
          {activeTab === "dashboard" && (
            <>
              {/* 4 Tailored Department KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="cursor-pointer hover:border-steel-blue/50 transition-colors" onClick={() => setActiveTab("team")}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Team Size</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{teamMembers.length}</div>
                    <p className="text-xs text-muted-foreground">{userDepartment} employees</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Present Today</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-green-600">{presentTeamCount}</div>
                    <p className="text-xs text-muted-foreground">
                      {teamMembers.length > 0 ? Math.round((presentTeamCount / teamMembers.length) * 100) : 0}% team
                      attendance
                    </p>
                  </CardContent>
                </Card>

                {/* Department-Specific 3rd KPI Card */}
                {deptProfile.showFieldInspector ? (
                  <Card
                    className="cursor-pointer transition-colors hover:border-amber-300"
                    onClick={() => setActiveTab("callouts")}
                  >
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        {deptProfile.kind === "hse" ? "Pending Field Compliance" : "Pending Field Reviews"}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className={`text-2xl font-bold ${pendingCalloutsCount > 0 ? "text-amber-600" : "text-navy"}`}>
                        {pendingCalloutsCount}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {pendingCalloutsCount > 0 ? "Awaiting GPS & timeframe sign-off" : "All field shifts reviewed"}
                      </p>
                    </CardContent>
                  </Card>
                ) : deptProfile.kind === "finance" ? (
                  <Card
                    className="cursor-pointer transition-colors hover:border-steel-blue"
                    onClick={() => setActiveTab("payroll")}
                  >
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">Monthly Overtime Logged</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-navy">{monthlyOvertimeHours} hrs</div>
                      <p className="text-xs text-muted-foreground">
                        {payrolls.length} payroll batch{payrolls.length === 1 ? "" : "es"} on file
                      </p>
                    </CardContent>
                  </Card>
                ) : deptProfile.kind === "internal_audit" ? (
                  <Card
                    className="cursor-pointer transition-colors hover:border-emerald-300"
                    onClick={() => setActiveTab("blockchain")}
                  >
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">Hashed Attendance Logs</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-emerald-700">{hashedAttendanceCount}</div>
                      <p className="text-xs text-muted-foreground">
                        {onChainAnchoredCount} anchored on Sepolia
                      </p>
                    </CardContent>
                  </Card>
                ) : deptProfile.kind === "it_ops" ? (
                  <Card
                    className="cursor-pointer transition-colors hover:border-amber-300"
                    onClick={() => setActiveTab("it-requests")}
                  >
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">Pending IT Requests</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className={`text-2xl font-bold ${pendingITRequestsCount > 0 ? "text-amber-600" : "text-navy"}`}>
                        {pendingITRequestsCount}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {openIssuesCount} open IT support ticket{openIssuesCount === 1 ? "" : "s"}
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  <Card
                    className="cursor-pointer transition-colors hover:border-steel-blue"
                    onClick={() => setActiveTab("leave")}
                  >
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-muted-foreground">Pending Leave Requests</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className={`text-2xl font-bold ${pendingTeamLeavesCount > 0 ? "text-amber-600" : "text-navy"}`}>
                        {pendingTeamLeavesCount}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {pendingTeamLeavesCount > 0 ? "Awaiting your review" : "All department requests reviewed"}
                      </p>
                    </CardContent>
                  </Card>
                )}

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Department</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-steel-blue truncate">{userDepartment}</div>
                    <p className="text-xs text-muted-foreground">{unitTypeCaption}</p>
                  </CardContent>
                </Card>
              </div>

              {/* Department-Specific Leadership Workbench Card */}
              {deptProfile.showFieldInspector && (
                <Card className={pendingFieldShifts.length > 0 ? "border-amber-200 bg-amber-50/30" : ""}>
                  <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
                    <div>
                      <CardTitle className="text-base text-navy flex items-center gap-2">
                        <Compass className="h-4 w-4 text-steel-blue" />
                        {deptProfile.kind === "hse"
                          ? "Field Crew Safety & GPS Compliance Reviews"
                          : "Pending Field Shift Reviews"}
                        {pendingFieldShifts.length > 0 && (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                            {pendingFieldShifts.length} awaiting review
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription>
                        {deptProfile.kind === "hse"
                          ? "Inspect field work and emergency call-out GPS clock-outs across ECG operations"
                          : "Inspect end-of-day field GPS clock-outs and approve or dismiss them directly"}
                      </CardDescription>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => setActiveTab("callouts")}>
                      Open Full GPS Inspector
                    </Button>
                  </CardHeader>
                  <CardContent>
                    {pendingFieldShifts.length === 0 ? (
                      <p className="text-sm text-muted-foreground py-3">
                        No pending field clock-outs awaiting your review right now.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {pendingFieldShifts.map((shift) => {
                          const isEmergency =
                            shift.dutyMode === "emergency_callout" ||
                            shift.status === "emergency" ||
                            Boolean(shift.dutyTimeline?.some((evt) => evt.mode === "emergency_callout"))
                          const isUnassigned = isUnassignedDepartment(shift.department)
                          const isBusy = quickReviewId === shift.id
                          const switchCount = shift.dutyTimeline && shift.dutyTimeline.length > 1 ? shift.dutyTimeline.length - 1 : 0
                          return (
                            <div
                              key={shift.id}
                              className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-lg border bg-white p-4"
                            >
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-sm text-navy">{shift.userName}</span>
                                  <Badge
                                    variant="outline"
                                    className={
                                      isEmergency
                                        ? "border-amber-200 bg-amber-50 text-amber-800"
                                        : "border-sky-200 bg-sky-50 text-sky-800"
                                    }
                                  >
                                    {isEmergency ? (
                                      <Zap className="mr-1 h-3 w-3" />
                                    ) : (
                                      <Briefcase className="mr-1 h-3 w-3" />
                                    )}
                                    {isEmergency ? "Emergency Call-Out" : "Field Work"}
                                  </Badge>
                                  {switchCount > 0 && (
                                    <Badge variant="outline" className="border-blue-200 bg-blue-50 text-steel-blue text-[11px]">
                                      <ArrowRightLeft className="mr-1 h-3 w-3" />
                                      {switchCount} mid-shift switch{switchCount === 1 ? "" : "es"}
                                    </Badge>
                                  )}
                                  <Badge variant="outline" className="text-[11px]">
                                    {isUnassigned ? "General (Unassigned)" : shift.department}
                                  </Badge>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3.5 w-3.5 text-steel-blue" />
                                    {shift.date} · {formatShiftTime(shift.checkIn)} → {formatShiftTime(shift.checkOut)}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="h-3.5 w-3.5 text-steel-blue" />
                                    {shift.checkOutLocation || shift.location || "Field Site"}
                                    {typeof shift.checkOutLatitude === "number" &&
                                      typeof shift.checkOutLongitude === "number" && (
                                        <span className="font-mono">
                                          ({shift.checkOutLatitude.toFixed(4)}, {shift.checkOutLongitude.toFixed(4)})
                                        </span>
                                      )}
                                  </span>
                                </div>
                                {switchCount > 0 && shift.dutyTimeline && (
                                  <p className="text-[11px] text-slate-600">
                                    Path:{" "}
                                    {shift.dutyTimeline
                                      .map((evt) =>
                                        evt.mode === "emergency_callout"
                                          ? "Emergency"
                                          : evt.mode === "field_work"
                                            ? "Field Work"
                                            : "Office",
                                      )
                                      .join(" → ")}
                                  </p>
                                )}
                                {shift.faultNote && (
                                  <p className="text-xs text-slate-600 truncate">Note: {shift.faultNote}</p>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={isBusy}
                                  onClick={() => handleOpenInInspector(shift.id)}
                                >
                                  <Compass className="mr-1.5 h-3.5 w-3.5" />
                                  Inspect GPS
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                                  disabled={isBusy}
                                  onClick={() => void handleQuickFieldDecision(shift, "approved")}
                                >
                                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                                  Approve
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="border-red-300 text-red-700 hover:bg-red-50"
                                  disabled={isBusy}
                                  onClick={() => void handleQuickFieldDecision(shift, "rejected")}
                                >
                                  <XCircle className="mr-1.5 h-3.5 w-3.5" />
                                  Dismiss
                                </Button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {deptProfile.kind === "finance" && (
                <Card className="border-steel-blue/40">
                  <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
                    <div>
                      <CardTitle className="text-base text-navy flex items-center gap-2">
                        <DollarSign className="h-4 w-4 text-steel-blue" />
                        Finance, Payroll &amp; Allowance Claims Snapshot
                      </CardTitle>
                      <CardDescription>
                        Review approved staff attendance, overtime hours, payroll batches, and field allowance claims across ECG
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-steel-blue/40 text-steel-blue"
                        onClick={() => setActiveTab("claims")}
                      >
                        <Receipt className="mr-1.5 h-4 w-4" />
                        Allowance Claims {pendingClaimsCount > 0 ? `(${pendingClaimsCount})` : ""}
                      </Button>
                      <Button
                        size="sm"
                        className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                        onClick={() => setActiveTab("payroll")}
                      >
                        Open Payroll &amp; Overtime
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                      <div className="rounded-lg border bg-slate-50 p-3">
                        <p className="text-xs text-muted-foreground">Active ECG Workforce</p>
                        <p className="text-lg font-bold text-navy mt-1">
                          {allUsersList.filter((u) => u.status === "Active").length} staff
                        </p>
                      </div>
                      <div className="rounded-lg border bg-slate-50 p-3">
                        <p className="text-xs text-muted-foreground">Overtime Logged ({currentMonth})</p>
                        <p className="text-lg font-bold text-navy mt-1">{monthlyOvertimeHours} hrs</p>
                      </div>
                      <div
                        className="rounded-lg border bg-amber-50/60 border-amber-200 p-3 cursor-pointer hover:border-amber-400 transition-colors"
                        onClick={() => setActiveTab("claims")}
                      >
                        <p className="text-xs text-amber-800">Pending Allowance Claims</p>
                        <p className="text-lg font-bold text-amber-900 mt-1">
                          {pendingClaimsCount} · GHS {pendingClaimsTotalGhs.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                      <div className="rounded-lg border bg-slate-50 p-3">
                        <p className="text-xs text-muted-foreground">Latest Payroll Batch</p>
                        <p className="text-lg font-bold text-navy mt-1 capitalize">
                          {latestPayroll ? `${latestPayroll.month} · ${latestPayroll.status}` : "No batch saved yet"}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {deptProfile.kind === "hse" && (
                <Card className="border-amber-200 bg-amber-50/20">
                  <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
                    <div>
                      <CardTitle className="text-base text-navy flex items-center gap-2">
                        <HardHat className="h-4 w-4 text-amber-600" />
                        Pre-Shift Safety &amp; PPE Checklists
                        {flaggedSafetyCount > 0 && (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                            {flaggedSafetyCount} requiring HSE review
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription>
                        Review field crew PPE compliance, hazard logs, and structured incident follow-ups across ECG
                      </CardDescription>
                    </div>
                    <Button
                      size="sm"
                      className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                      onClick={() => setActiveTab("safety")}
                    >
                      Open Safety &amp; PPE Queue
                    </Button>
                  </CardHeader>
                </Card>
              )}

              {deptProfile.kind === "it_ops" && (
                <Card className="border-steel-blue/40">
                  <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
                    <div>
                      <CardTitle className="text-base text-navy flex items-center gap-2">
                        <Laptop className="h-4 w-4 text-steel-blue" />
                        IT Equipment, Asset &amp; Access Provisioning
                        {pendingITRequestsCount > 0 && (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                            {pendingITRequestsCount} pending
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription>
                        Assign ECG asset tags, fulfill laptop/radio/SIM requests, and provision system access
                      </CardDescription>
                    </div>
                    <Button
                      size="sm"
                      className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                      onClick={() => setActiveTab("it-requests")}
                    >
                      Manage IT Requests
                    </Button>
                  </CardHeader>
                </Card>
              )}

              {deptProfile.kind === "internal_audit" && (
                <Card className="border-steel-blue/40">
                  <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
                    <div>
                      <CardTitle className="text-base text-navy flex items-center gap-2">
                        <FileWarning className="h-4 w-4 text-steel-blue" />
                        Audit Exceptions &amp; Compliance Sign-Off
                        {openAuditExceptionsCount > 0 && (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                            {openAuditExceptionsCount} open
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription>
                        {remediationAuditCount > 0
                          ? `${remediationAuditCount} department remediation response${remediationAuditCount === 1 ? "" : "s"} ready for compliance sign-off`
                          : "Raise formal audit exceptions, track departmental remediation, and sign off closures"}
                      </CardDescription>
                    </div>
                    <Button
                      size="sm"
                      className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                      onClick={() => setActiveTab("audit")}
                    >
                      Open Audit Exceptions
                    </Button>
                  </CardHeader>
                </Card>
              )}

              {deptProfile.kind === "office_ops" && (
                <Card className="border-steel-blue/40">
                  <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
                    <div>
                      <CardTitle className="text-base text-navy flex items-center gap-2">
                        <ClipboardList className="h-4 w-4 text-steel-blue" />
                        Departmental Requisitions &amp; Shift Roster
                        {pendingRequisitionsCount > 0 && (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                            {pendingRequisitionsCount} pending requisitions
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription>
                        Approve cross-department supply, stores, vehicle, or legal requisitions and schedule team shift rosters
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-steel-blue/40 text-steel-blue"
                        onClick={() => setActiveTab("roster")}
                      >
                        <CalendarRange className="mr-1.5 h-4 w-4" />
                        Shift Roster
                      </Button>
                      <Button
                        size="sm"
                        className="bg-steel-blue hover:bg-steel-blue/90 text-white"
                        onClick={() => setActiveTab("requisitions")}
                      >
                        Review Requisitions
                      </Button>
                    </div>
                  </CardHeader>
                </Card>
              )}

              {deptProfile.showBlockchainLedger && (
                <div className="space-y-2">
                  <BlockchainLedgerCard />
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2">
                  <TimeTracking
                    employeeRole="supervisor"
                    officeOnly={!deptProfile.supportsFieldDispatch}
                    onAttendanceChange={loadData}
                  />
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      {deptProfile.crossDepartmentActivity ? "System Audit Trail" : "Recent Team Activity"}
                    </CardTitle>
                    <CardDescription>
                      {deptProfile.crossDepartmentActivity
                        ? "Read-only ECG audit events"
                        : `${userDepartment} department activity`}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3 max-h-[340px] overflow-y-auto">
                      {recentActivities.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-6">
                          No recent {userDepartment} activity recorded yet.
                        </p>
                      ) : (
                        recentActivities.map((act) => (
                          <div key={act.id} className="border-b pb-2.5 last:border-0">
                            <div className="flex items-center justify-between">
                              <Badge variant="outline" className="text-xs">
                                {act.eventType}
                              </Badge>
                              <span className="text-[11px] text-muted-foreground">
                                {new Date(act.createdAt).toLocaleDateString()}
                              </span>
                            </div>
                            <p className="text-sm mt-1">{act.description}</p>
                            <p className="text-xs text-muted-foreground">{act.userName}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>

              <RecentShiftsStrip
                records={myAttendanceRecords}
                onViewFullHistory={() => setActiveTab("history")}
              />
            </>
          )}

          {activeTab === "team" && (
            <Card>
              <CardHeader>
                <CardTitle>{userDepartment} Team Directory &amp; Today&apos;s Status</CardTitle>
                <CardDescription>
                  Employees assigned to {userDepartment} on {today}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Job Title</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Today&apos;s Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {teamMembers.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                          No employees are currently assigned to {userDepartment}. Ask Admin or HR to assign staff to{" "}
                          {userDepartment} in User Management.
                        </TableCell>
                      </TableRow>
                    ) : (
                      teamMembers.map((member) => {
                        const rec = attendanceByUserId.get(member.uid) || attendanceByUserId.get(member.id)
                        return (
                          <TableRow key={member.id}>
                            <TableCell className="font-medium">{member.name}</TableCell>
                            <TableCell>{member.jobTitle || "Employee"}</TableCell>
                            <TableCell>{member.email}</TableCell>
                            <TableCell>
                              {rec ? (
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge
                                      className={
                                        rec.status === "field_work" || rec.dutyMode === "field_work"
                                          ? "bg-sky-100 text-sky-900"
                                          : rec.status === "emergency" || rec.dutyMode === "emergency_callout"
                                            ? "bg-amber-100 text-amber-900"
                                            : "bg-green-100 text-green-800"
                                      }
                                    >
                                      {rec.status === "field_work"
                                        ? "Field Work"
                                        : rec.status === "emergency"
                                          ? "Emergency Call-Out"
                                          : rec.status === "out" && rec.clockOutMethod === "field"
                                            ? "Field Clock-Out"
                                            : rec.status}
                                    </Badge>
                                  </div>
                                  {(() => {
                                    const latestEvt =
                                      rec.dutyTimeline && rec.dutyTimeline.length > 0
                                        ? rec.dutyTimeline[rec.dutyTimeline.length - 1]
                                        : null
                                    const siteLabel = latestEvt?.location || rec.location || "Office"
                                    const siteLat = latestEvt?.latitude ?? rec.latitude
                                    const siteLng = latestEvt?.longitude ?? rec.longitude
                                    const switched = Boolean(rec.dutyTimeline && rec.dutyTimeline.length > 1)
                                    return (
                                      <>
                                        {(siteLabel || typeof siteLat === "number") && (
                                          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                            <MapPin className="h-3 w-3 text-steel-blue shrink-0" />
                                            <span>{siteLabel}</span>
                                            {typeof siteLat === "number" && typeof siteLng === "number" && (
                                              <span className="font-mono">
                                                ({siteLat.toFixed(4)}, {siteLng.toFixed(4)})
                                              </span>
                                            )}
                                          </div>
                                        )}
                                        {switched && (
                                          <div className="flex items-center gap-1 text-[10px] font-medium text-steel-blue">
                                            <ArrowRightLeft className="h-2.5 w-2.5 shrink-0" />
                                            {rec.dutyTimeline!.length - 1} mid-shift switch
                                            {rec.dutyTimeline!.length - 1 === 1 ? "" : "es"}
                                          </div>
                                        )}
                                      </>
                                    )
                                  })()}
                                </div>
                              ) : (
                                <Badge variant="outline">Not Clocked In</Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button variant="outline" size="sm" onClick={() => handleViewMemberDetails(member)}>
                                <Eye className="h-4 w-4 mr-1" />
                                View
                              </Button>
                            </TableCell>
                          </TableRow>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {activeTab === "callouts" && deptProfile.showFieldInspector && (
            <SupervisorFieldInspector
              departmentFilter={deptProfile.fieldInspectorCrossDepartment ? undefined : userDepartment}
              initialSelectedId={selectedInspectorShiftId}
              onReviewed={() => void loadData()}
            />
          )}

          {activeTab === "work-orders" && deptProfile.showWorkOrders && (
            <WorkOrdersPanel
              mode="supervisor"
              department={userDepartment}
              teamMembers={teamMembers}
              onChanged={() => void loadData()}
            />
          )}

          {activeTab === "safety" && deptProfile.showSafetyChecklists && (
            <SafetyChecklistsPanel
              mode={deptProfile.safetyChecklistsCrossDepartment ? "hse" : "department"}
              department={userDepartment}
              onChanged={() => void loadData()}
            />
          )}

          {activeTab === "it-requests" && deptProfile.showITRequestsQueue && (
            <ITRequestsPanel mode="it" onChanged={() => void loadData()} />
          )}

          {activeTab === "my-it-requests" && !deptProfile.showITRequestsQueue && (
            <ITRequestsPanel mode="staff" onChanged={() => void loadData()} />
          )}

          {activeTab === "audit" && deptProfile.showAuditExceptions && (
            <AuditExceptionsPanel
              mode={deptProfile.isAuditIssuer ? "auditor" : "department"}
              department={userDepartment}
              onChanged={() => void loadData()}
            />
          )}

          {activeTab === "payroll" && deptProfile.showPayrollReview && <PayrollManagement />}

          {activeTab === "claims" && deptProfile.showExpenseClaimsApproval && (
            <ExpenseClaimsPanel
              mode={deptProfile.expenseClaimsReadOnly ? "audit" : "finance"}
              onChanged={() => void loadData()}
            />
          )}

          {activeTab === "my-claims" && !deptProfile.showExpenseClaimsApproval && (
            <ExpenseClaimsPanel mode="staff" onChanged={() => void loadData()} />
          )}

          {activeTab === "requisitions" && deptProfile.showRequisitionsQueue && (
            <OfficeRequisitionsPanel
              mode="reviewer"
              reviewerDepartment={userDepartment}
              onChanged={() => void loadData()}
            />
          )}

          {activeTab === "my-requisitions" && !deptProfile.showRequisitionsQueue && (
            <OfficeRequisitionsPanel mode="staff" onChanged={() => void loadData()} />
          )}

          {activeTab === "roster" && deptProfile.showShiftRoster && (
            <ShiftRosterPanel
              mode="supervisor"
              department={userDepartment}
              teamMembers={teamMembers}
              onChanged={() => void loadData()}
            />
          )}

          {activeTab === "blockchain" && deptProfile.showBlockchainLedger && (
            <div className="space-y-6">
              <BlockchainLedgerCard />
              {deptProfile.showIntegrityAudit && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-navy">Read-Only Attendance Hash Verification</CardTitle>
                    <CardDescription>
                      Audit cryptographic SHA-256 hashes and Ethereum Sepolia proofs across ECG departments
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="rounded-md border overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Staff Member</TableHead>
                            <TableHead>Department</TableHead>
                            <TableHead>Date</TableHead>
                            <TableHead>Check In / Out</TableHead>
                            <TableHead>Proof</TableHead>
                            <TableHead className="text-right">Verify</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {allAttendanceRecords.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                                No attendance records available for audit yet.
                              </TableCell>
                            </TableRow>
                          ) : (
                            allAttendanceRecords.slice(0, 30).map((rec) => {
                              const verification = verifiedMap[rec.id]
                              return (
                                <TableRow key={rec.id}>
                                  <TableCell className="font-medium">{rec.userName}</TableCell>
                                  <TableCell>{rec.department}</TableCell>
                                  <TableCell>{rec.date}</TableCell>
                                  <TableCell className="text-xs">
                                    {formatShiftTime(rec.checkIn)} → {formatShiftTime(rec.checkOut)}
                                  </TableCell>
                                  <TableCell>
                                    {rec.txHash ? (
                                      <a
                                        href={`https://sepolia.etherscan.io/tx/${rec.txHash}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-xs font-mono text-steel-blue hover:underline"
                                      >
                                        Sepolia Tx
                                        <ExternalLink className="h-3 w-3" />
                                      </a>
                                    ) : rec.blockchainHash ? (
                                      <span className="text-xs font-mono text-muted-foreground">
                                        {rec.blockchainHash.slice(0, 12)}…
                                      </span>
                                    ) : (
                                      <span className="text-xs text-muted-foreground">Not hashed</span>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    {verification ? (
                                      <Badge
                                        className={
                                          verification.verified
                                            ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100"
                                            : "bg-red-100 text-red-800 hover:bg-red-100"
                                        }
                                      >
                                        {verification.anchoredOnChain
                                          ? "On-Chain Verified"
                                          : verification.verified
                                            ? "SHA-256 Valid"
                                            : "Mismatch"}
                                      </Badge>
                                    ) : (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={verifyingId === rec.id}
                                        onClick={() => void handleVerifyRecord(rec.id)}
                                      >
                                        {verifyingId === rec.id ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                        ) : (
                                          <ShieldCheck className="h-3.5 w-3.5 mr-1" />
                                        )}
                                        Verify
                                      </Button>
                                    )}
                                  </TableCell>
                                </TableRow>
                              )
                            })
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {activeTab === "history" && <AttendanceHistory />}
          {activeTab === "leave" && (
            <div className="space-y-6">
              <LeaveManagement userRole="supervisor" department={userDepartment} />
              <div className="space-y-2">
                <div className="rounded-md border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs text-navy">
                  Submitting your own leave? Department Head leave requests route upward to{" "}
                  <strong>{getReportingSuperiorLabel(profile?.role || "supervisor", userDepartment)}</strong>.
                </div>
                <LeaveForm />
              </div>
            </div>
          )}
          {activeTab === "reports" && (
            <AttendanceReport
              lockedDepartment={deptProfile.crossDepartmentReports ? undefined : userDepartment}
              allowedUserIds={deptProfile.crossDepartmentReports ? undefined : reportAllowedUserIds}
            />
          )}
          {activeTab === "issues" && (
            <IssuesList
              mode={deptProfile.kind === "hse" ? "hse" : deptProfile.kind === "it_ops" ? "it" : "department"}
              departmentFilter={deptProfile.kind === "hse" || deptProfile.kind === "it_ops" ? undefined : userDepartment}
              headerAction={<ReportIssueForm onSubmitted={() => void loadData()} />}
              onChanged={() => void loadData()}
            />
          )}
          {activeTab === "profile" && <UserProfile />}

          {activeTab === "settings" && (
            <Card className="max-w-2xl">
              <CardHeader>
                <CardTitle>{userDepartment} Leadership Preferences</CardTitle>
                <CardDescription>Configure team alert and notification preferences</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Email Notifications</Label>
                    <p className="text-xs text-muted-foreground">Receive summary digests via email</p>
                  </div>
                  <Switch
                    checked={settings.emailNotifications}
                    onCheckedChange={(checked) => setSettings({ ...settings, emailNotifications: checked })}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Team Attendance Alerts</Label>
                    <p className="text-xs text-muted-foreground">Highlight late or missed check-ins for your team</p>
                  </div>
                  <Switch
                    checked={settings.teamAlerts}
                    onCheckedChange={(checked) => setSettings({ ...settings, teamAlerts: checked })}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Leave Request Notifications</Label>
                    <p className="text-xs text-muted-foreground">Alert when a team member submits a leave application</p>
                  </div>
                  <Switch
                    checked={settings.leaveNotifications}
                    onCheckedChange={(checked) => setSettings({ ...settings, leaveNotifications: checked })}
                  />
                </div>
                <Button
                  onClick={handleSaveSettings}
                  disabled={isSavingSettings}
                  className="bg-steel-blue hover:bg-steel-blue/90"
                >
                  <Save className="mr-2 h-4 w-4" />
                  {isSavingSettings ? "Saving..." : "Save Preferences"}
                </Button>
              </CardContent>
            </Card>
          )}
        </main>
      </div>
      <CybersecurityAwareness />
    </div>
  )
}
