"use client"

import type React from "react"
import { createContext, useContext, useEffect, useState, useCallback, useRef } from "react"
import type { User as FirebaseUser } from "firebase/auth"
import type { AppUser } from "@/lib/api-client"

async function loadAuthDeps() {
  const [firebaseAuth, firebaseLib, apiClient] = await Promise.all([
    import("firebase/auth"),
    import("@/lib/firebase"),
    import("@/lib/api-client"),
  ])
  return { firebaseAuth, firebaseLib, apiClient }
}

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
      const { syncCurrentUserProfile } = await import("@/lib/api-client")
      const synced = await syncCurrentUserProfile(user, initialProfile)
      setProfile(synced)
      return synced
    },
    [],
  )

  useEffect(() => {
    let active = true
    let unsubscribe: (() => void) | null = null

    const initAuth = async () => {
      try {
        const { firebaseAuth, firebaseLib, apiClient } = await loadAuthDeps()
        if (!active) return

        if (apiClient.isExpressMode()) {
          setAuthReady(true)
          setLoading(false)
          return
        }

        void firebaseLib.testConnection()
        const auth = firebaseLib.getFirebaseAuth()
        unsubscribe = firebaseAuth.onAuthStateChanged(auth, async (user) => {
          if (!active) return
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
          if (active) {
            setAuthReady(true)
            setLoading(false)
          }
        })
      } catch (error) {
        console.error("Failed to initialize authentication:", error)
        if (active) {
          setAuthReady(true)
          setLoading(false)
        }
      }
    }

    void initAuth()

    return () => {
      active = false
      if (unsubscribe) unsubscribe()
    }
  }, [syncProfileForUser])

  const signInWithGoogle = useCallback(async () => {
    const { firebaseAuth, firebaseLib, apiClient } = await loadAuthDeps()
    const credential = await firebaseAuth.signInWithPopup(
      firebaseLib.getFirebaseAuth(),
      firebaseLib.getGoogleProvider(),
    )
    const synced = await syncProfileForUser(credential.user)
    await apiClient
      .createAuditLog({
        eventType: "User login",
        description: `${synced.name} signed in via Google`,
        userRole: synced.role,
        userName: synced.name,
        userEmail: synced.email,
      })
      .catch(() => {})
    return synced
  }, [syncProfileForUser])

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const { firebaseAuth, firebaseLib, apiClient } = await loadAuthDeps()
      const credential = await firebaseAuth.signInWithEmailAndPassword(
        firebaseLib.getFirebaseAuth(),
        email.trim(),
        password,
      )
      const synced = await syncProfileForUser(credential.user)
      await apiClient
        .createAuditLog({
          eventType: "User login",
          description: `${synced.name} signed in via Email & Password`,
          userRole: synced.role,
          userName: synced.name,
          userEmail: synced.email,
        })
        .catch(() => {})
      return synced
    },
    [syncProfileForUser],
  )

  const signUpWithEmail = useCallback(
    async (data: EmailSignUpInput) => {
      const { firebaseAuth, firebaseLib, apiClient } = await loadAuthDeps()
      const trimmedName = data.name.trim().slice(0, 120)
      pendingSignUpProfileRef.current = {
        name: trimmedName,
        department: data.department,
        jobTitle: data.jobTitle,
      }
      try {
        const credential = await firebaseAuth.createUserWithEmailAndPassword(
          firebaseLib.getFirebaseAuth(),
          data.email.trim(),
          data.password,
        )
        if (trimmedName) {
          await firebaseAuth.updateProfile(credential.user, { displayName: trimmedName }).catch(() => {})
        }
        const synced = await syncProfileForUser(credential.user, pendingSignUpProfileRef.current)
        // Send verification email in background without blocking immediate sign-in
        void firebaseAuth.sendEmailVerification(credential.user).catch(() => {})
        await apiClient
          .createAuditLog({
            eventType: "User registration",
            description: `${synced.name} created an account via Email & Password`,
            userRole: synced.role,
            userName: synced.name,
            userEmail: synced.email,
          })
          .catch(() => {})
        return synced
      } finally {
        pendingSignUpProfileRef.current = null
      }
    },
    [syncProfileForUser],
  )

  const resetPassword = useCallback(async (email: string) => {
    const { firebaseAuth, firebaseLib } = await loadAuthDeps()
    await firebaseAuth.sendPasswordResetEmail(firebaseLib.getFirebaseAuth(), email.trim())
  }, [])

  const setExpressSession = useCallback((user: AppUser) => {
    setProfile(user)
    setAuthReady(true)
    setLoading(false)
  }, [])

  const signOutUser = useCallback(async () => {
    const { firebaseAuth, firebaseLib, apiClient } = await loadAuthDeps()
    if (profile) {
      await apiClient
        .createAuditLog({
          eventType: "User logout",
          description: `${profile.name} signed out`,
          userRole: profile.role,
          userName: profile.name,
          userEmail: profile.email,
        })
        .catch(() => {})
    }
    await apiClient.logout()
    if (!apiClient.isExpressMode()) {
      await firebaseAuth.signOut(firebaseLib.getFirebaseAuth()).catch(() => {})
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
