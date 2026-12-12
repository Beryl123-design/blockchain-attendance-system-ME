"use client"

import { useState, useEffect, useCallback } from "react"
import { ArrowUpDown, MoreHorizontal, Pencil, Trash, AlertCircle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { toast } from "@/components/ui/use-toast"
import { Toaster } from "@/components/ui/toaster"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { getUsers, updateUser, deleteUser, createAuditLog, type AppUser } from "@/lib/api-client"
import { useAuth } from "@/components/auth-provider"
import {
  formatRoleLabel,
  getAvailableRolesForDepartment,
  getDepartmentOptions,
  getJobTitlePlaceholder,
  normalizeDepartmentName,
  normalizeUserRoleAndDepartment,
  resolveRoleForDepartment,
  type UserRole,
} from "@/lib/departments"

export function UsersList() {
  const { profile, refreshProfile } = useAuth()
  const [searchTerm, setSearchTerm] = useState("")
  const [users, setUsers] = useState<AppUser[]>([])
  const [loading, setLoading] = useState(true)
  const [userToDelete, setUserToDelete] = useState<AppUser | null>(null)
  const [userToEdit, setUserToEdit] = useState<AppUser | null>(null)
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [sortConfig, setSortConfig] = useState<{
    key: keyof AppUser | null
    direction: "ascending" | "descending"
  }>({
    key: null,
    direction: "ascending",
  })

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    try {
      const list = await getUsers(profile)
      setUsers(list)
    } catch (error) {
      toast({
        title: "Failed to Load Users",
        description: error instanceof Error ? error.message : "Could not load users.",
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }, [profile])

  useEffect(() => {
    void fetchUsers()
  }, [fetchUsers])

  const requestSort = (key: keyof AppUser) => {
    let direction: "ascending" | "descending" = "ascending"
    if (sortConfig.key === key && sortConfig.direction === "ascending") {
      direction = "descending"
    }
    setSortConfig({ key, direction })
  }

  const sortedUsers = [...users].sort((a, b) => {
    if (!sortConfig.key) return 0
    const aValue = String(a[sortConfig.key] || "")
    const bValue = String(b[sortConfig.key] || "")
    if (aValue < bValue) return sortConfig.direction === "ascending" ? -1 : 1
    if (aValue > bValue) return sortConfig.direction === "ascending" ? 1 : -1
    return 0
  })

  const filteredUsers = sortedUsers.filter(
    (user) =>
      user.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.department.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.jobTitle.toLowerCase().includes(searchTerm.toLowerCase()),
  )

  const handleDeleteUser = async () => {
    if (!userToDelete) return
    setIsSaving(true)
    try {
      await deleteUser(userToDelete.id)
      setUsers((prev) => prev.filter((u) => u.id !== userToDelete.id))
      await createAuditLog({
        eventType: "User Management",
        description: `Deleted user ${userToDelete.name} (${userToDelete.email})`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      toast({
        title: "User Deleted",
        description: `${userToDelete.name} has been removed from the database.`,
      })
    } catch (error) {
      toast({
        title: "Delete Failed",
        description: error instanceof Error ? error.message : "Could not delete user.",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
      setUserToDelete(null)
      setIsDeleteDialogOpen(false)
    }
  }

  const actorIsAdmin = profile?.role === "admin"

  const handleEditChange = (field: keyof AppUser, value: string) => {
    if (!userToEdit) return
    if (field === "department") {
      const nextRole = resolveRoleForDepartment(userToEdit.role, value, actorIsAdmin)
      setUserToEdit({ ...userToEdit, department: value, role: nextRole })
      return
    }
    setUserToEdit({ ...userToEdit, [field]: value })
  }

  const handleSyncSavedUsers = async () => {
    if (!profile) return
    setIsSaving(true)
    try {
      let updatedCount = 0
      for (const u of users) {
        if (!actorIsAdmin && u.role === "admin") continue
        const normalized = normalizeUserRoleAndDepartment(u.role, u.department)
        if (normalized.changed || u.department !== normalized.department) {
          await updateUser(u.id, { department: normalized.department })
          updatedCount += 1
        }
      }
      await fetchUsers()
      await refreshProfile().catch(() => {})
      toast({
        title: "Saved Users Synced",
        description:
          updatedCount > 0
            ? `Aligned ${updatedCount} existing user profile(s) to the updated ECG department & role structure.`
            : "All saved user profiles are already aligned with the ECG department structure.",
      })
    } catch (error) {
      toast({
        title: "Sync Failed",
        description: error instanceof Error ? error.message : "Could not sync saved users.",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
    }
  }

  const handleEditSubmit = async () => {
    if (!userToEdit) return
    setIsSaving(true)
    try {
      const updated = await updateUser(userToEdit.id, {
        name: userToEdit.name,
        email: userToEdit.email,
        department: normalizeDepartmentName(userToEdit.department) || userToEdit.department,
        jobTitle: userToEdit.jobTitle,
        role: userToEdit.role,
        status: userToEdit.status,
      })
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)))
      if (profile && (updated.id === profile.id || updated.uid === profile.uid)) {
        await refreshProfile().catch(() => {})
      }
      await createAuditLog({
        eventType: "User Management",
        description: `Updated user ${updated.name} (${updated.department}, ${updated.role}, ${updated.status})`,
        userRole: profile?.role,
        userName: profile?.name,
        userEmail: profile?.email,
      }).catch(() => {})

      toast({
        title: "User Updated",
        description: `${updated.name}'s information has been updated.`,
      })
      setUserToEdit(null)
      setIsEditDialogOpen(false)
    } catch (error) {
      toast({
        title: "Update Failed",
        description: error instanceof Error ? error.message : "Could not update user.",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <CardTitle>Users</CardTitle>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Input
            placeholder="Search users..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="sm:w-64"
          />
          {actorIsAdmin && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleSyncSavedUsers()}
              disabled={loading || isSaving}
              title="Align all existing saved users with the canonical ECG department & role structure"
            >
              Sync Saved Users
            </Button>
          )}
          <Button variant="outline" size="icon" onClick={() => void fetchUsers()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <div className="flex items-center">
                  Name
                  <Button variant="ghost" size="sm" className="ml-1 h-8 p-0" onClick={() => requestSort("name")}>
                    <ArrowUpDown className="h-4 w-4" />
                  </Button>
                </div>
              </TableHead>
              <TableHead>Email</TableHead>
              <TableHead>
                <div className="flex items-center">
                  Department
                  <Button variant="ghost" size="sm" className="ml-1 h-8 p-0" onClick={() => requestSort("department")}>
                    <ArrowUpDown className="h-4 w-4" />
                  </Button>
                </div>
              </TableHead>
              <TableHead>Job Title</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>
                <div className="flex items-center">
                  Status
                  <Button variant="ghost" size="sm" className="ml-1 h-8 p-0" onClick={() => requestSort("status")}>
                    <ArrowUpDown className="h-4 w-4" />
                  </Button>
                </div>
              </TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  Loading users...
                </TableCell>
              </TableRow>
            ) : filteredUsers.length > 0 ? (
              filteredUsers.map((user) => (
                <TableRow key={user.id}>
                  <TableCell className="font-medium">{user.name}</TableCell>
                  <TableCell>{user.email}</TableCell>
                  <TableCell>{normalizeDepartmentName(user.department) || user.department}</TableCell>
                  <TableCell>{user.jobTitle}</TableCell>
                  <TableCell>{formatRoleLabel(user.role, user.department)}</TableCell>
                  <TableCell>
                    <Badge variant={user.status === "Active" ? "default" : "secondary"}>{user.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon">
                          <MoreHorizontal className="h-4 w-4" />
                          <span className="sr-only">Open menu</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => {
                            setUserToEdit({
                              ...user,
                              department: normalizeDepartmentName(user.department) || user.department,
                            })
                            setIsEditDialogOpen(true)
                          }}
                        >
                          <Pencil className="mr-2 h-4 w-4" />
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => {
                            setUserToDelete(user)
                            setIsDeleteDialogOpen(true)
                          }}
                        >
                          <Trash className="mr-2 h-4 w-4" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center">
                  <div className="flex flex-col items-center justify-center text-muted-foreground">
                    <AlertCircle className="h-8 w-8 mb-2" />
                    <p>No users found</p>
                    <p className="text-sm">Add a new user or adjust your search filter</p>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>

      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure you want to delete this user?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete {userToDelete?.name}&apos;s record from the
              database.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDeleteUser()}
              disabled={isSaving}
              className="bg-destructive text-destructive-foreground"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
            <DialogDescription>Make changes to the user&apos;s information. Click save when done.</DialogDescription>
          </DialogHeader>
          {userToEdit && (
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="edit-name" className="text-right">Name</Label>
                <Input
                  id="edit-name"
                  value={userToEdit.name}
                  onChange={(e) => handleEditChange("name", e.target.value)}
                  className="col-span-3"
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="edit-email" className="text-right">Email</Label>
                <Input
                  id="edit-email"
                  value={userToEdit.email}
                  onChange={(e) => handleEditChange("email", e.target.value)}
                  className="col-span-3"
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="edit-dept" className="text-right">Department</Label>
                <Select
                  value={normalizeDepartmentName(userToEdit.department)}
                  onValueChange={(value) => handleEditChange("department", value)}
                >
                  <SelectTrigger id="edit-dept" className="col-span-3">
                    <SelectValue placeholder="Select ECG department" />
                  </SelectTrigger>
                  <SelectContent>
                    {getDepartmentOptions(userToEdit.department, actorIsAdmin).map((dept) => (
                      <SelectItem key={dept} value={dept}>
                        {dept}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="edit-job" className="text-right">Job Title</Label>
                <Input
                  id="edit-job"
                  placeholder={getJobTitlePlaceholder(userToEdit.department)}
                  value={userToEdit.jobTitle}
                  onChange={(e) => handleEditChange("jobTitle", e.target.value)}
                  className="col-span-3"
                />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="edit-role" className="text-right">Role</Label>
                <Select
                  value={userToEdit.role}
                  onValueChange={(value) => handleEditChange("role", value as UserRole)}
                >
                  <SelectTrigger id="edit-role" className="col-span-3">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    {getAvailableRolesForDepartment(userToEdit.department, actorIsAdmin).map((r) => (
                      <SelectItem key={r.value} value={r.value}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="edit-status" className="text-right">Status</Label>
                <Select
                  value={userToEdit.status}
                  onValueChange={(value) => handleEditChange("status", value as "Active" | "Inactive")}
                >
                  <SelectTrigger id="edit-status" className="col-span-3">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" onClick={() => void handleEditSubmit()} disabled={isSaving}>
              {isSaving ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Toaster />
    </Card>
  )
}
