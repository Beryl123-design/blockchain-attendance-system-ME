"use client"

import type React from "react"
import { useState, useEffect, useRef } from "react"
import { User, Mail, Briefcase, Building, Calendar, Edit, Save, Upload, Trash2, Camera, Phone, MapPin, AlertTriangle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toast } from "@/components/ui/use-toast"
import { Toaster } from "@/components/ui/toaster"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useAuth } from "@/components/auth-provider"
import { updateUser, createAuditLog } from "@/lib/api-client"
import { getDepartmentOptions, getJobTitlePlaceholder, isEffectiveHR, normalizeDepartmentName } from "@/lib/departments"

interface UserProfileProps {
  isEditable?: boolean
}

export function UserProfile({ isEditable = true }: UserProfileProps) {
  const { profile, firebaseUser, refreshProfile } = useAuth()
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [avatarPreview, setAvatarPreview] = useState("")
  const [profileData, setProfileData] = useState({
    name: "",
    email: "",
    department: "",
    jobTitle: "",
    joinDate: "",
    phoneNumber: "",
    address: "",
    emergencyContact: "",
  })
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!profile) return
    setProfileData({
      name: profile.name || "",
      email: profile.email || "",
      department: normalizeDepartmentName(profile.department) || "",
      jobTitle: profile.jobTitle || "",
      joinDate: profile.joinDate || new Date().toISOString().split("T")[0],
      phoneNumber: profile.phoneNumber || "",
      address: profile.address || "",
      emergencyContact: profile.emergencyContact || "",
    })
    if (firebaseUser?.photoURL && !avatarPreview) {
      setAvatarPreview(firebaseUser.photoURL)
    }
  }, [profile, firebaseUser?.photoURL, avatarPreview])

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target
    setProfileData((prev) => ({ ...prev, [name]: value }))
  }

  const canEditDepartment =
    profile?.role === "admin" || isEffectiveHR(profile?.role, profile?.department)

  const handleSaveProfile = async () => {
    if (!profile) return
    setIsSaving(true)
    try {
      await updateUser(profile.id, {
        name: profileData.name,
        ...(canEditDepartment ? { department: normalizeDepartmentName(profileData.department) || profileData.department } : {}),
        jobTitle: profileData.jobTitle,
        joinDate: profileData.joinDate,
        phoneNumber: profileData.phoneNumber,
        address: profileData.address,
        emergencyContact: profileData.emergencyContact,
      })

      await refreshProfile()
      await createAuditLog({
        eventType: "Profile Update",
        description: `${profileData.name} updated their profile information.`,
        userRole: profile.role,
        userName: profileData.name,
        userEmail: profile.email,
      }).catch(() => {})

      setIsEditing(false)
      toast({
        title: "Profile Updated",
        description: "Your profile has been saved to the database.",
      })
    } catch (error) {
      toast({
        title: "Update Failed",
        description: error instanceof Error ? error.message : "Could not update profile.",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
    }
  }

  const getInitials = () => {
    if (!profileData.name) return "U"
    const nameParts = profileData.name.trim().split(/\s+/)
    if (nameParts.length === 1) return nameParts[0].charAt(0).toUpperCase()
    return (nameParts[0].charAt(0) + nameParts[nameParts.length - 1].charAt(0)).toUpperCase()
  }

  const handleProfilePictureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024 || !file.type.startsWith("image/")) {
      toast({
        title: "Invalid File",
        description: "Please select an image file under 5MB.",
        variant: "destructive",
      })
      return
    }
    const reader = new FileReader()
    reader.onload = (event) => {
      setAvatarPreview(String(event.target?.result || ""))
    }
    reader.readAsDataURL(file)
  }

  const handleDeleteProfilePicture = () => {
    setAvatarPreview("")
    setShowDeleteDialog(false)
    toast({
      title: "Profile Picture Removed",
      description: "Avatar preview cleared.",
    })
  }

  return (
    <Card className="border-steel-blue">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-navy">My Profile</CardTitle>
          {isEditable && !isEditing && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsEditing(true)}
              className="border-steel-blue text-steel-blue hover:bg-steel-blue/10"
            >
              <Edit className="mr-2 h-4 w-4" />
              Edit Profile
            </Button>
          )}
        </div>
        <CardDescription>View and manage your personal information</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col items-center space-y-4 md:flex-row md:items-start md:space-x-6 md:space-y-0">
          <div className="flex flex-col items-center space-y-2">
            <div className="relative">
              <Avatar className="h-24 w-24 border-2 border-steel-blue">
                {avatarPreview ? (
                  <AvatarImage src={avatarPreview} alt={profileData.name} />
                ) : (
                  <AvatarFallback className="bg-navy text-white text-xl">{getInitials()}</AvatarFallback>
                )}
              </Avatar>

              {isEditing && (
                <div className="absolute -bottom-2 -right-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" className="h-8 w-8 rounded-full bg-steel-blue text-white">
                        <Camera className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>
                        <Upload className="mr-2 h-4 w-4" />
                        Upload Photo
                      </DropdownMenuItem>
                      {avatarPreview && (
                        <DropdownMenuItem onClick={() => setShowDeleteDialog(true)}>
                          <Trash2 className="mr-2 h-4 w-4" />
                          Remove Photo
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    accept="image/*"
                    onChange={handleProfilePictureUpload}
                  />
                </div>
              )}
            </div>
            <div className="text-center">
              <h3 className="text-lg font-semibold text-navy">{profileData.name}</h3>
              <p className="text-sm text-muted-foreground">{profileData.jobTitle}</p>
            </div>
          </div>

          <div className="w-full space-y-4 md:flex-1">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="name" className="flex items-center text-navy">
                  <User className="mr-2 h-4 w-4 text-steel-blue" />
                  Full Name
                </Label>
                {isEditing ? (
                  <Input id="name" name="name" value={profileData.name} onChange={handleInputChange} className="border-steel-blue/50" />
                ) : (
                  <div className="rounded-md border border-steel-blue/30 p-2">{profileData.name}</div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="email" className="flex items-center text-navy">
                  <Mail className="mr-2 h-4 w-4 text-steel-blue" />
                  Email Address
                </Label>
                <div className="rounded-md border border-steel-blue/30 p-2">{profileData.email}</div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="department" className="flex items-center text-navy">
                  <Building className="mr-2 h-4 w-4 text-steel-blue" />
                  Department
                </Label>
                {isEditing && canEditDepartment ? (
                  <Select
                    value={normalizeDepartmentName(profileData.department)}
                    onValueChange={(value) => setProfileData((prev) => ({ ...prev, department: value }))}
                  >
                    <SelectTrigger id="department" className="border-steel-blue/50">
                      <SelectValue placeholder="Select ECG department" />
                    </SelectTrigger>
                    <SelectContent>
                      {getDepartmentOptions(profileData.department).map((dept) => (
                        <SelectItem key={dept} value={dept}>
                          {dept}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="rounded-md border border-steel-blue/30 bg-slate-50/70 p-2 flex items-center justify-between">
                    <span>{normalizeDepartmentName(profileData.department) || "Unassigned"}</span>
                    {isEditing && !canEditDepartment && (
                      <span className="text-[11px] text-muted-foreground">Managed by Admin / HR</span>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="jobTitle" className="flex items-center text-navy">
                  <Briefcase className="mr-2 h-4 w-4 text-steel-blue" />
                  Job Title
                </Label>
                {isEditing ? (
                  <Input
                    id="jobTitle"
                    name="jobTitle"
                    placeholder={getJobTitlePlaceholder(profileData.department)}
                    value={profileData.jobTitle}
                    onChange={handleInputChange}
                    className="border-steel-blue/50"
                  />
                ) : (
                  <div className="rounded-md border border-steel-blue/30 p-2">{profileData.jobTitle}</div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="joinDate" className="flex items-center text-navy">
                  <Calendar className="mr-2 h-4 w-4 text-steel-blue" />
                  Join Date
                </Label>
                {isEditing ? (
                  <Input id="joinDate" name="joinDate" type="date" value={profileData.joinDate} onChange={handleInputChange} className="border-steel-blue/50" />
                ) : (
                  <div className="rounded-md border border-steel-blue/30 p-2">
                    {profileData.joinDate ? new Date(profileData.joinDate).toLocaleDateString() : "Not set"}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="phoneNumber" className="flex items-center text-navy">
                  <Phone className="mr-2 h-4 w-4 text-steel-blue" />
                  Phone Number
                </Label>
                {isEditing ? (
                  <Input id="phoneNumber" name="phoneNumber" value={profileData.phoneNumber} onChange={handleInputChange} placeholder="Enter your phone number" className="border-steel-blue/50" />
                ) : (
                  <div className="rounded-md border border-steel-blue/30 p-2">{profileData.phoneNumber || "Not provided"}</div>
                )}
              </div>
            </div>

            {isEditing && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="address" className="flex items-center text-navy">
                    <MapPin className="mr-2 h-4 w-4 text-steel-blue" />
                    Address
                  </Label>
                  <Input id="address" name="address" value={profileData.address} onChange={handleInputChange} placeholder="Enter your address" className="border-steel-blue/50" />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="emergencyContact" className="flex items-center text-navy">
                    <AlertTriangle className="mr-2 h-4 w-4 text-steel-blue" />
                    Emergency Contact
                  </Label>
                  <Input id="emergencyContact" name="emergencyContact" value={profileData.emergencyContact} onChange={handleInputChange} placeholder="Name and phone number" className="border-steel-blue/50" />
                </div>
              </>
            )}
          </div>
        </div>
      </CardContent>

      {isEditing && (
        <CardFooter className="flex justify-end space-x-2">
          <Button variant="outline" onClick={() => setIsEditing(false)}>
            Cancel
          </Button>
          <Button className="bg-steel-blue hover:bg-steel-blue/90" onClick={() => void handleSaveProfile()} disabled={isSaving}>
            <Save className="mr-2 h-4 w-4" />
            {isSaving ? "Saving..." : "Save Changes"}
          </Button>
        </CardFooter>
      )}

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove Profile Picture?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to clear your profile picture preview?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteProfilePicture}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Toaster />
    </Card>
  )
}
