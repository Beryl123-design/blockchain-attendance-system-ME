"use client"

import type React from "react"
import { useState, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "@/components/ui/use-toast"
import { Toaster } from "@/components/ui/toaster"
import { createUser, getUsers, createAuditLog, isExpressMode, type AppUser } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"

export type User = AppUser

const departments = [
  "Engineering",
  "Customer Service",
  "Finance",
  "Human Resources",
  "Operations",
  "Technical Services",
  "Metering",
  "Distribution",
  "Commercial",
  "Information Technology",
  "Legal",
  "Procurement",
  "Administration",
]

const roles = [
  { value: "employee", label: "Employee" },
  { value: "supervisor", label: "Supervisor" },
  { value: "hr", label: "HR Personnel" },
  { value: "admin", label: "System Administrator" },
]

export function AddUserForm() {
  const { profile } = useAuth()
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    department: "Engineering",
    jobTitle: "",
    role: "employee",
    password: "",
  })
  const [userCount, setUserCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)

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
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.name.trim() || !formData.email.trim()) {
      toast({
        title: "Missing Fields",
        description: "Name and email are required.",
        variant: "destructive",
      })
      return
    }

    setIsSubmitting(true)
    try {
      const existingUsers = await getUsers(profile)
      if (existingUsers.some((u) => u.email.toLowerCase() === formData.email.trim().toLowerCase())) {
        toast({
          title: "Duplicate Email",
          description: `A user with email ${formData.email} already exists.`,
          variant: "destructive",
        })
        return
      }

      const created = await createUser({
        name: formData.name,
        email: formData.email,
        department: formData.department || "General",
        jobTitle: formData.jobTitle || "Staff",
        role: formData.role || "employee",
        password: formData.password || undefined,
        status: "Active",
      })

      await createAuditLog({
        eventType: "User Management",
        description: `Created user account for ${created.name} (${created.role})`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      setUserCount(existingUsers.length + 1)
      toast({
        title: "User Added",
        description: `${created.name} has been saved to the database.`,
      })

      setFormData({
        name: "",
        email: "",
        department: "Engineering",
        jobTitle: "",
        role: "employee",
        password: "",
      })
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
        <CardDescription>Add a new employee to the database. Total users: {userCount}</CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="name">Full Name</Label>
              <Input
                id="name"
                name="name"
                placeholder="John Doe"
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
                placeholder="john.doe@company.com"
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
                placeholder="Electrical Engineer"
                value={formData.jobTitle}
                onChange={handleChange}
                required
              />
            </div>
            {isExpressMode() && (
              <div className="space-y-2">
                <Label htmlFor="password">Temporary Password</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  value={formData.password}
                  onChange={handleChange}
                  required
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="user-type">User Role</Label>
              <Select value={formData.role} onValueChange={(value) => handleSelectChange("role", value)}>
                <SelectTrigger id="user-type">
                  <SelectValue placeholder="Select user role" />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => (
                    <SelectItem key={role.value} value={role.value}>
                      {role.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Saving..." : "Add User"}
          </Button>
        </CardFooter>
      </form>
      <Toaster />
    </Card>
  )
}
