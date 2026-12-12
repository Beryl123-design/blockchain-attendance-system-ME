"use client"

import type React from "react"
import { useState, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { toast } from "@/components/ui/use-toast"
import { Toaster } from "@/components/ui/toaster"
import { createUser, getUsers, createAuditLog, type AppUser } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import {
  formatRoleLabel,
  getAvailableRolesForDepartment,
  getDepartmentOptions,
  getJobTitlePlaceholder,
  resolveRoleForDepartment,
  type UserRole,
} from "@/lib/departments"
import { CheckCircle2, Copy, Eye, EyeOff, RefreshCw, X } from "lucide-react"

export type User = AppUser

function generateTemporaryPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
  const lower = "abcdefghjkmnpqrstuvwxyz"
  const digits = "23456789"
  const all = upper + lower + digits
  const pick = (chars: string) => chars[Math.floor(Math.random() * chars.length)]

  const segment = (len: number) =>
    Array.from({ length: len }, () => pick(all)).join("")

  return `${pick(upper)}${pick(lower)}${pick(digits)}${segment(1)}-${segment(4)}-${pick(upper)}${pick(digits)}${segment(2)}`
}

interface CreatedCredentials {
  name: string
  email: string
  department: string
  role: UserRole
  password: string
}

export function AddUserForm() {
  const { profile } = useAuth()
  const [formData, setFormData] = useState<{
    name: string
    email: string
    department: string
    jobTitle: string
    role: UserRole
    password: string
  }>({
    name: "",
    email: "",
    department: "Engineering",
    jobTitle: "",
    role: "employee",
    password: "",
  })
  const [showPassword, setShowPassword] = useState(false)
  const [userCount, setUserCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [createdCredentials, setCreatedCredentials] = useState<CreatedCredentials | null>(null)

  const actorIsAdmin = profile?.role === "admin"
  const departments = getDepartmentOptions(undefined, actorIsAdmin)
  const availableRoles = getAvailableRolesForDepartment(formData.department, actorIsAdmin)
  const selectedRoleOption = availableRoles.find((r) => r.value === formData.role)

  const refreshCount = useCallback(async () => {
    try {
      const list = await getUsers(profile)
      setUserCount(list.length)
    } catch {
      // handled gracefully
    }
  }, [profile])

  useEffect(() => {
    void refreshCount()
  }, [refreshCount])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const handleSelectChange = (name: string, value: string) => {
    if (name === "department") {
      setFormData((prev) => ({
        ...prev,
        department: value,
        role: resolveRoleForDepartment(prev.role, value, actorIsAdmin),
      }))
      return
    }
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const handleGeneratePassword = () => {
    setFormData((prev) => ({ ...prev, password: generateTemporaryPassword() }))
    setShowPassword(true)
  }

  const handleCopyCredentials = async () => {
    if (!createdCredentials) return
    const roleLabel = formatRoleLabel(createdCredentials.role, createdCredentials.department)
    const text = [
      `Name: ${createdCredentials.name}`,
      `Department: ${createdCredentials.department}`,
      `Role: ${roleLabel}`,
      `Email: ${createdCredentials.email}`,
      `Temporary Password: ${createdCredentials.password}`,
      `Sign in with Email & Password, then use "Forgot password?" anytime to set a new password.`,
    ].join("\n")
    try {
      await navigator.clipboard.writeText(text)
      toast({
        title: "Copied to Clipboard",
        description: "Login credentials copied so you can share them with the employee.",
      })
    } catch {
      toast({
        title: "Copy Failed",
        description: "Please copy the email and password manually from the confirmation box.",
        variant: "destructive",
      })
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedEmail = formData.email.trim().toLowerCase()
    const trimmedName = formData.name.trim()
    const trimmedPassword = formData.password.trim()

    if (!trimmedName || !trimmedEmail) {
      toast({
        title: "Missing Fields",
        description: "Name and email are required.",
        variant: "destructive",
      })
      return
    }

    if (trimmedPassword.length < 8) {
      toast({
        title: "Temporary Password Too Short",
        description: "Please enter a temporary password with at least 8 characters.",
        variant: "destructive",
      })
      return
    }

    setIsSubmitting(true)
    setCreatedCredentials(null)
    try {
      const existingUsers = await getUsers(profile)
      const duplicateRealAccount = existingUsers.find(
        (u) => u.email.toLowerCase() === trimmedEmail && !u.id.startsWith("usr_"),
      )
      if (duplicateRealAccount) {
        toast({
          title: "Duplicate Email",
          description: `A user account with email ${trimmedEmail} already exists.`,
          variant: "destructive",
        })
        return
      }

      const created = await createUser({
        name: trimmedName,
        email: trimmedEmail,
        department: formData.department || "General",
        jobTitle: formData.jobTitle || "Staff",
        role: formData.role || "employee",
        password: trimmedPassword,
        status: "Active",
      })

      await createAuditLog({
        eventType: "User Management",
        description: `Created user account and login credentials for ${created.name} (${created.role})`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      await refreshCount()
      setCreatedCredentials({
        name: created.name,
        email: created.email,
        department: created.department,
        role: created.role,
        password: trimmedPassword,
      })

      toast({
        title: "User Account Created",
        description: `${created.name} can now sign in immediately with Email & Password.`,
      })

      setFormData({
        name: "",
        email: "",
        department: "Engineering",
        jobTitle: "",
        role: "employee",
        password: "",
      })
      setShowPassword(false)
    } catch (error) {
      toast({
        title: "Failed to Add User",
        description: error instanceof Error ? error.message : "Could not create user.",
        variant: "destructive",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add New User</CardTitle>
        <CardDescription>
          Create an employee profile and Email &amp; Password login in one step. Total users: {userCount}
        </CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-4">
          {createdCredentials && (
            <Alert className="border-emerald-200 bg-emerald-50 text-emerald-950">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <AlertTitle className="text-emerald-900">
                    Login ready for {createdCredentials.name}
                  </AlertTitle>
                  <AlertDescription className="text-xs text-emerald-900/90 space-y-1">
                    <p>
                      <strong>Email:</strong> {createdCredentials.email}
                    </p>
                    <p>
                      <strong>Temporary Password:</strong>{" "}
                      <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono">
                        {createdCredentials.password}
                      </code>
                    </p>
                    <p>
                      They can sign in immediately on the login page into their assigned role and change their
                      password anytime via <strong>Forgot password?</strong>.
                    </p>
                    <div className="pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleCopyCredentials}
                        className="h-7 border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100"
                      >
                        <Copy className="mr-1.5 h-3.5 w-3.5" />
                        Copy Login Details
                      </Button>
                    </div>
                  </AlertDescription>
                </div>
                <button
                  type="button"
                  onClick={() => setCreatedCredentials(null)}
                  className="text-emerald-700 hover:text-emerald-950"
                  aria-label="Dismiss confirmation"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="name">Full Name</Label>
              <Input
                id="name"
                name="name"
                placeholder="Kwame Mensah"
                value={formData.name}
                onChange={handleChange}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                placeholder="kwame.mensah@ecg.com.gh"
                value={formData.email}
                onChange={handleChange}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="department">Department</Label>
              <Select value={formData.department} onValueChange={(value) => handleSelectChange("department", value)}>
                <SelectTrigger id="department">
                  <SelectValue placeholder="Select department" />
                </SelectTrigger>
                <SelectContent>
                  {departments.map((dept) => (
                    <SelectItem key={dept} value={dept}>
                      {dept}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="jobTitle">Job Title</Label>
              <Input
                id="jobTitle"
                name="jobTitle"
                placeholder={getJobTitlePlaceholder(formData.department)}
                value={formData.jobTitle}
                onChange={handleChange}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-type">Role in Department</Label>
              <Select value={formData.role} onValueChange={(value) => handleSelectChange("role", value)}>
                <SelectTrigger id="user-type">
                  <SelectValue placeholder="Select user role" />
                </SelectTrigger>
                <SelectContent>
                  {availableRoles.map((role) => (
                    <SelectItem key={role.value} value={role.value}>
                      {role.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedRoleOption?.helper && (
                <p className="text-xs text-muted-foreground">{selectedRoleOption.helper}</p>
              )}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Temporary Password</Label>
                <button
                  type="button"
                  onClick={handleGeneratePassword}
                  className="inline-flex items-center gap-1 text-xs font-medium text-steel-blue hover:underline"
                >
                  <RefreshCw className="h-3 w-3" />
                  Generate
                </button>
              </div>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Min 8 characters"
                  minLength={8}
                  value={formData.password}
                  onChange={handleChange}
                  required
                  className="pr-11"
                />
                <button
                  type="button"
                  data-inline-button="true"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 z-10 flex w-10 items-center justify-center text-navy/80 hover:text-navy"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                Creates their login immediately without signing you out. They can change it anytime via Forgot password.
              </p>
            </div>
          </div>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Creating Account..." : "Add User"}
          </Button>
        </CardFooter>
      </form>
      <Toaster />
    </Card>
  )
}
