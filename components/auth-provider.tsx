"use client"

import type React from "react"
import { createContext, useContext, useEffect, useState, useCallback, useRef } from "react"
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  signOut,
  type User as FirebaseUser,
} from "firebase/auth"
import { getFirebaseAuth, getGoogleProvider, testConnection } from "@/lib/firebase"
import {
  type AppUser,
  syncCurrentUserProfile,
  createAuditLog,
  isExpressMode,
  logout as apiLogout,
} from "@/lib/api-client"

interface EmailSignUpInput {
  email: string
  password: string
  name: string
  department?: string
  jobTitle?: string
}

interface AuthContextValue {
  authReady: boolean
  loading: boolean
  firebaseUser: FirebaseUser | null
  profile: AppUser | null
  activeRole: AppUser["role"] | null
  selectedUserDetail: AppUser | null
  setSelectedUserDetail: (user: AppUser | null) => void
  setPreviewRole: (role: AppUser["role"] | null) => void
  signInWithGoogle: () => Promise<AppUser>
  signInWithEmail: (email: string, password: string) => Promise<AppUser>
  signUpWithEmail: (data: EmailSignUpInput) => Promise<AppUser>
  resetPassword: (email: string) => Promise<void>
  setExpressSession: (user: AppUser) => void
  signOutUser: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null)
  const [profile, setProfile] = useState<AppUser | null>(null)
  const [previewRole, setPreviewRoleState] = useState<AppUser["role"] | null>(null)
  const [selectedUserDetail, setSelectedUserDetail] = useState<AppUser | null>(null)
  const pendingSignUpProfileRef = useRef<{ name?: string; department?: string; jobTitle?: string } | null>(null)

  const syncProfileForUser = useCallback(
    async (user: FirebaseUser, initialProfile?: { name?: string; department?: string; jobTitle?: string }) => {
      const synced = await syncCurrentUserProfile(user, initialProfile)
      setProfile(synced)
      return synced
    },
    [],
  )

  useEffect(() => {
    if (isExpressMode()) {
      setAuthReady(true)
      setLoading(false)
      return
    }

    void testConnection()
    const auth = getFirebaseAuth()
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user)
      if (user) {
        setLoading(true)
        const pendingMeta = pendingSignUpProfileRef.current || undefined
        try {
          await syncProfileForUser(user, pendingMeta)
        } catch (error) {
          console.error("Failed to sync user profile (retrying once):", error)
          try {
            await new Promise((r) => setTimeout(r, 600))
            await syncProfileForUser(user, pendingMeta)
          } catch (retryError) {
            console.error("Profile sync retry failed:", retryError)
          }
        }
      } else {
        setProfile(null)
        setPreviewRoleState(null)
      }
      setAuthReady(true)
      setLoading(false)
    })

    return () => unsubscribe()
  }, [syncProfileForUser])

  const signInWithGoogle = useCallback(async () => {
    const credential = await signInWithPopup(getFirebaseAuth(), getGoogleProvider())
    const synced = await syncProfileForUser(credential.user)
    await createAuditLog({
      eventType: "User login",
      description: `${synced.name} signed in via Google`,
      userRole: synced.role,
      userName: synced.name,
      userEmail: synced.email,
    }).catch(() => {})
    return synced
  }, [syncProfileForUser])

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const credential = await signInWithEmailAndPassword(getFirebaseAuth(), email.trim(), password)
      const synced = await syncProfileForUser(credential.user)
      await createAuditLog({
        eventType: "User login",
        description: `${synced.name} signed in via Email & Password`,
        userRole: synced.role,
        userName: synced.name,
        userEmail: synced.email,
      }).catch(() => {})
      return synced
    },
    [syncProfileForUser],
  )

  const signUpWithEmail = useCallback(
    async (data: EmailSignUpInput) => {
      const trimmedName = data.name.trim().slice(0, 120)
      pendingSignUpProfileRef.current = {
        name: trimmedName,
        department: data.department,
        jobTitle: data.jobTitle,
      }
      try {
        const credential = await createUserWithEmailAndPassword(
          getFirebaseAuth(),
          data.email.trim(),
          data.password,
        )
        if (trimmedName) {
          await updateProfile(credential.user, { displayName: trimmedName }).catch(() => {})
        }
        const synced = await syncProfileForUser(credential.user, pendingSignUpProfileRef.current)
        // Send verification email in background without blocking immediate sign-in
        void sendEmailVerification(credential.user).catch(() => {})
        await createAuditLog({
          eventType: "User registration",
          description: `${synced.name} created an account via Email & Password`,
          userRole: synced.role,
          userName: synced.name,
          userEmail: synced.email,
        }).catch(() => {})
        return synced
      } finally {
        pendingSignUpProfileRef.current = null
      }
    },
    [syncProfileForUser],
  )

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(getFirebaseAuth(), email.trim())
  }, [])

  const setExpressSession = useCallback((user: AppUser) => {
    setProfile(user)
    setAuthReady(true)
    setLoading(false)
  }, [])

  const signOutUser = useCallback(async () => {
    if (profile) {
      await createAuditLog({
        eventType: "User logout",
        description: `${profile.name} signed out`,
        userRole: profile.role,
        userName: profile.name,
        userEmail: profile.email,
      }).catch(() => {})
    }
    await apiLogout()
    if (!isExpressMode()) {
      await signOut(getFirebaseAuth()).catch(() => {})
    }
    setProfile(null)
    setFirebaseUser(null)
    setPreviewRoleState(null)
    setSelectedUserDetail(null)
  }, [profile])

  const refreshProfile = useCallback(async () => {
    if (firebaseUser) {
      await syncProfileForUser(firebaseUser)
    }
  }, [firebaseUser, syncProfileForUser])

  const setPreviewRole = useCallback(
    (role: AppUser["role"] | null) => {
      // Only genuine admins may switch dashboard previews
      if (profile?.role === "admin") {
        setPreviewRoleState(role)
      }
    },
    [profile?.role],
  )

  const activeRole: AppUser["role"] | null = profile
    ? profile.role === "admin" && previewRole
      ? previewRole
      : profile.role
    : null

  return (
    <AuthContext.Provider
      value={{
        authReady,
        loading,
        firebaseUser,
        profile,
        activeRole,
        selectedUserDetail,
        setSelectedUserDetail,
        setPreviewRole,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resetPassword,
        setExpressSession,
        signOutUser,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider")
  }
  return ctx
}
