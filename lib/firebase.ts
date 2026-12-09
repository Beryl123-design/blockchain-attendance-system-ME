import { initializeApp, getApps, deleteApp, type FirebaseApp } from "firebase/app"
import {
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  deleteUser as deleteFirebaseAuthUser,
  GoogleAuthProvider,
  type Auth,
} from "firebase/auth"
import { getFirestore, doc, getDocFromServer, type Firestore } from "firebase/firestore"
import firebaseConfig from "../firebase-applet-config.json"

let cachedApp: FirebaseApp | null = null
let cachedDb: Firestore | null = null
let cachedAuth: Auth | null = null
let cachedGoogleProvider: GoogleAuthProvider | null = null

export function getFirebaseApp(): FirebaseApp {
  if (!cachedApp) {
    const defaultApp = getApps().find((app) => app.name === "[DEFAULT]")
    cachedApp = defaultApp ?? initializeApp(firebaseConfig)
  }
  return cachedApp
}

export function getFirebaseDb(): Firestore {
  if (!cachedDb) {
    cachedDb = getFirestore(getFirebaseApp(), firebaseConfig.firestoreDatabaseId)
  }
  return cachedDb
}

export function getFirebaseAuth(): Auth {
  if (!cachedAuth) {
    cachedAuth = getAuth(getFirebaseApp())
  }
  return cachedAuth
}

export function getGoogleProvider(): GoogleAuthProvider {
  if (!cachedGoogleProvider) {
    cachedGoogleProvider = new GoogleAuthProvider()
  }
  return cachedGoogleProvider
}

export interface ProvisionedAuthAccount {
  uid: string
  rollback: () => Promise<void>
  cleanup: () => Promise<void>
}

function formatProvisionAuthError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  if (raw.includes("auth/email-already-in-use")) {
    return "An account with this email already exists in Firebase Authentication. If this person already has a login, update their role in User Management or have them use Forgot password."
  }
  if (raw.includes("auth/weak-password")) {
    return "Temporary password is too weak. Please use at least 8 characters."
  }
  if (raw.includes("auth/operation-not-allowed")) {
    return "Email/Password sign-in is not enabled in Firebase Console yet. Enable it under Authentication → Sign-in method → Email/Password."
  }
  if (raw.includes("auth/invalid-email")) {
    return "Please enter a valid email address."
  }
  return raw || "Could not create login credentials."
}

/**
 * Creates a Firebase Email/Password Auth account using a temporary secondary FirebaseApp
 * with in-memory persistence so the currently signed-in Admin/HR session is never affected.
 */
export async function provisionEmailPasswordAccount(
  email: string,
  password: string,
  displayName: string,
): Promise<ProvisionedAuthAccount> {
  const appName = `user-provisioner-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const secondaryApp = initializeApp(firebaseConfig, appName)
  const secondaryAuth = initializeAuth(secondaryApp, {
    persistence: inMemoryPersistence,
  })

  let cleanedUp = false
  const cleanup = async () => {
    if (cleanedUp) return
    cleanedUp = true
    await signOut(secondaryAuth).catch(() => {})
    await deleteApp(secondaryApp).catch(() => {})
  }

  try {
    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      email.trim().toLowerCase(),
      password,
    )
    const trimmedName = displayName.trim().slice(0, 120)
    if (trimmedName) {
      await updateProfile(credential.user, { displayName: trimmedName }).catch(() => {})
    }

    const rollback = async () => {
      await deleteFirebaseAuthUser(credential.user).catch(() => {})
      await cleanup()
    }

    return {
      uid: credential.user.uid,
      rollback,
      cleanup,
    }
  } catch (error) {
    await cleanup()
    throw new Error(formatProvisionAuthError(error))
  }
}

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string
  operationType: OperationType
  path: string | null
  authInfo: {
    userId?: string | null
    email?: string | null
    emailVerified?: boolean | null
    isAnonymous?: boolean | null
    tenantId?: string | null
    providerInfo?: {
      providerId?: string | null
      email?: string | null
    }[]
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = cachedAuth?.currentUser ?? (typeof window !== "undefined" ? getFirebaseAuth().currentUser : null)
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  }
  console.error("Firestore Error: ", JSON.stringify(errInfo))
  throw new Error(JSON.stringify(errInfo))
}

let connectionTested = false

export async function testConnection(): Promise<void> {
  if (typeof window === "undefined" || connectionTested) return
  connectionTested = true
  try {
    await getDocFromServer(doc(getFirebaseDb(), "test", "connection"))
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.")
    }
  }
}
