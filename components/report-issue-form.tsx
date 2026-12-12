"use client"

import type React from "react"
import { useState } from "react"
import { AlertCircle, ShieldAlert, Building2, Wrench, Shield, Crown, Briefcase } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/use-toast"
import { createIssue, createAuditLog, type IssueRoutingTarget } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import { getDirectorateForDepartment, normalizeDepartmentName } from "@/lib/departments"

interface IssueOption {
  value: string
  label: string
  baseTarget: "department" | "hse" | "admin" | "ciso"
  defaultPriority: "low" | "medium" | "high"
}

const ISSUE_OPTIONS: IssueOption[] = [
  {
    value: "operational",
    label: "Operational Support",
    baseTarget: "department",
    defaultPriority: "medium",
  },
  {
    value: "missing",
    label: "Missing Attendance Record",
    baseTarget: "department",
    defaultPriority: "medium",
  },
  {
    value: "roster",
    label: "Shift / Roster Discrepancy",
    baseTarget: "department",
    defaultPriority: "medium",
  },
  {
    value: "safety",
    label: "Safety Hazard / Incident",
    baseTarget: "hse",
    defaultPriority: "high",
  },
  {
    value: "unauthorized-access",
    label: "Unauthorized Access / Suspicious Activity",
    baseTarget: "ciso",
    defaultPriority: "high",
  },
  {
    value: "gps-spoofing",
    label: "GPS Spoofing / Attendance Tampering",
    baseTarget: "ciso",
    defaultPriority: "high",
  },
  {
    value: "phishing-vuln",
    label: "Phishing / Security Vulnerability",
    baseTarget: "ciso",
    defaultPriority: "high",
  },
  {
    value: "check-in",
    label: "Check-in System Error",
    baseTarget: "admin",
    defaultPriority: "high",
  },
  {
    value: "blockchain",
    label: "Blockchain Verification Failed",
    baseTarget: "admin",
    defaultPriority: "high",
  },
  {
    value: "location",
    label: "Location Verification Error",
    baseTarget: "admin",
    defaultPriority: "medium",
  },
  {
    value: "network",
    label: "System Access / Network Issue",
    baseTarget: "admin",
    defaultPriority: "high",
  },
  {
    value: "other",
    label: "Other Operational / Governance Issue",
    baseTarget: "department",
    defaultPriority: "low",
  },
]

interface ReportIssueFormProps {
  onSubmitted?: () => void
}

export function ReportIssueForm({ onSubmitted }: ReportIssueFormProps = {}) {
  const { profile } = useAuth()
  const [open, setOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formData, setFormData] = useState({
    issueType: "",
    description: "",
  })

  const userDepartment = normalizeDepartmentName(profile?.department) || "General"
  const reporterRole = profile?.role || "employee"
  const selectedOption = ISSUE_OPTIONS.find((opt) => opt.value === formData.issueType) || null

  const resolveRoutingTarget = (opt: IssueOption): IssueRoutingTarget => {
    if (opt.baseTarget === "ciso") {
      // If the CISO themselves reports a security governance escalation, route to Managing Director
      return reporterRole === "ciso" ? "md" : "ciso"
    }
    if (opt.baseTarget === "hse") {
      // If HSE Head reports an executive safety escalation, route upward to Technical Directorate
      if (reporterRole === "supervisor" && userDepartment === "Health, Safety & Environment (HSE)") {
        return "director"
      }
      return "hse"
    }
    if (opt.baseTarget === "admin") {
      // System Admin escalates technical/platform blockers to their Directorate Head
      if (reporterRole === "admin") return "director"
      return "admin"
    }
    // Departmental / Operational issue — route upward along reporting hierarchy
    if (reporterRole === "director" || reporterRole === "ciso" || reporterRole === "md") {
      return "md"
    }
    if (reporterRole === "supervisor" || reporterRole === "hr" || reporterRole === "admin") {
      return userDepartment === "Internal Audit" ? "md" : "director"
    }
    return "department"
  }

  const effectiveTarget: IssueRoutingTarget | null = selectedOption ? resolveRoutingTarget(selectedOption) : null

  const getRoutingLabel = (target: IssueRoutingTarget) => {
    if (target === "ciso") return "Chief Information Security Officer (CISO)"
    if (target === "md") return "Managing Director (Executive Management)"
    if (target === "director") {
      const dir = getDirectorateForDepartment(userDepartment)
      return dir.replace(/^Directorate of /, "Director of ")
    }
    if (target === "hse") return "HSE Department Head"
    if (target === "admin") return "System Administrator / IT"
    return `${userDepartment} Department Head`
  }

  const getRoutingExplanation = (target: IssueRoutingTarget) => {
    if (target === "ciso") {
      return "Handled independently by the CISO Office (separate from System Admin / IT) and logged for security audit."
    }
    if (target === "md") {
      return "Routed directly to the Managing Director's executive queue and recorded in the governance audit trail."
    }
    if (target === "director") {
      return `Routed upward to your Directorate Head (${getDirectorateForDepartment(userDepartment)}) for leadership resolution.`
    }
    if (target === "admin") {
      return "Handled directly by System Administration / IT."
    }
    if (target === "hse") {
      return `Handled by HSE leadership and visible to ${userDepartment} Head. Logged in the system audit trail.`
    }
    return "Handled by your Department Head and recorded in the System Admin audit log for reference."
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedOption || !effectiveTarget || !formData.description.trim()) {
      toast({
        title: "Missing Details",
        description: "Please select an issue type and describe the problem.",
        variant: "destructive",
      })
      return
    }

    setSubmitting(true)
    try {
      await createIssue({
        issueType: selectedOption.label,
        title: selectedOption.label,
        description: formData.description.trim(),
        priority: selectedOption.defaultPriority,
        reporterName: profile?.name,
        department: userDepartment,
        routingTarget: effectiveTarget,
      })

      const routedTo = getRoutingLabel(effectiveTarget)

      await createAuditLog({
        eventType: effectiveTarget === "ciso" ? "Security Incident Reported" : "Issue Reported",
        description: `${profile?.name || "Staff"} (${userDepartment}, ${reporterRole}) reported "${selectedOption.label}" — routed to ${routedTo}`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      toast({
        title: "Issue Routed",
        description: `Your report has been routed to ${routedTo} and logged for audit.`,
      })
      setFormData({ issueType: "", description: "" })
      setOpen(false)
      onSubmitted?.()
    } catch (error) {
      toast({
        title: "Submission Failed",
        description: error instanceof Error ? error.message : "Could not submit issue.",
        variant: "destructive",
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <AlertCircle className="mr-2 h-4 w-4" />
          Report Issue
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Report an Issue or Security Incident</DialogTitle>
            <DialogDescription>
              Issues route automatically up your reporting chain (Department Head, Directorate Head, Managing Director, HSE, IT, or independent CISO).
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="issueType">Issue Category</Label>
              <Select
                value={formData.issueType}
                onValueChange={(value) => setFormData((prev) => ({ ...prev, issueType: value }))}
              >
                <SelectTrigger id="issueType">
                  <SelectValue placeholder="Select issue type" />
                </SelectTrigger>
                <SelectContent>
                  {ISSUE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selectedOption && effectiveTarget && (
              <div
                className={`rounded-md border px-3 py-2 text-xs flex items-start gap-2 ${
                  effectiveTarget === "ciso"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-950"
                    : effectiveTarget === "md"
                      ? "bg-indigo-50 border-indigo-200 text-indigo-950"
                      : effectiveTarget === "director"
                        ? "bg-blue-50 border-blue-200 text-navy"
                        : effectiveTarget === "admin"
                          ? "bg-sky-50 border-sky-200 text-steel-blue"
                          : effectiveTarget === "hse"
                            ? "bg-amber-50 border-amber-200 text-amber-900"
                            : "bg-slate-50 border-slate-200 text-slate-700"
                }`}
              >
                {effectiveTarget === "ciso" ? (
                  <Shield className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700" />
                ) : effectiveTarget === "md" ? (
                  <Crown className="h-4 w-4 shrink-0 mt-0.5 text-indigo-700" />
                ) : effectiveTarget === "director" ? (
                  <Briefcase className="h-4 w-4 shrink-0 mt-0.5 text-steel-blue" />
                ) : effectiveTarget === "admin" ? (
                  <Wrench className="h-4 w-4 shrink-0 mt-0.5" />
                ) : effectiveTarget === "hse" ? (
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <Building2 className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-medium">Routed to: {getRoutingLabel(effectiveTarget)}</p>
                  <p className="opacity-85 mt-0.5">{getRoutingExplanation(effectiveTarget)}</p>
                </div>
              </div>
            )}

            <div className="grid gap-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                placeholder="Please describe the issue or security incident in detail..."
                value={formData.description}
                onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                className="min-h-[100px]"
                required
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={submitting} className="bg-steel-blue hover:bg-steel-blue/90">
              {submitting ? "Submitting..." : "Submit Issue"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
