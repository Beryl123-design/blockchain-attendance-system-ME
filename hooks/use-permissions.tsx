"use client"

import { useCallback } from "react"
import { type Permission, hasPermission, hasAnyPermission, hasAllPermissions } from "@/lib/rbac"
import { useAuth } from "@/components/auth-provider"

export function usePermissions() {
  const { activeRole: userRole, loading } = useAuth()

  const can = useCallback(
    (permission: string | Permission): boolean => {
      if (!userRole) return false
      return hasPermission(userRole, permission as Permission)
    },
    [userRole],
  )

  const canAny = useCallback(
    (permissions: Permission[]): boolean => {
      if (!userRole) return false
      return hasAnyPermission(userRole, permissions)
    },
    [userRole],
  )

  const canAll = useCallback(
    (permissions: Permission[]): boolean => {
      if (!userRole) return false
      return hasAllPermissions(userRole, permissions)
    },
    [userRole],
  )

  return { userRole, loading, can, canAny, canAll }
}
