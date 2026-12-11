import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  writeBatch,
  type Timestamp,
} from "firebase/firestore"
import type { User as FirebaseUser } from "firebase/auth"
import {
  getFirebaseDb,
  getFirebaseAuth,
  provisionEmailPasswordAccount,
  OperationType,
  handleFirestoreError,
} from "@/lib/firebase"
import { normalizeDepartmentName, normalizeUserRoleAndDepartment } from "@/lib/departments"

// Transport mode: "express" routes to /api/express/* -> Express + Prisma; default is live Firestore
const API_MODE = process.env.NEXT_PUBLIC_API_MODE === "express" ? "express" : "firestore"
const BOOTSTRAPPED_ADMIN_EMAIL = "beryldanso@gmail.com"

// In-memory Express bearer token (never stored in localStorage)
let expressAccessToken: string | null = null

export function isExpressMode(): boolean {
  return API_MODE === "express"
}

export function setExpressToken(token: string | null): void {
  expressAccessToken = token
}

export function getExpressToken(): string | null {
  return expressAccessToken
}

// --- Unified Data Models (aligned with schema.prisma & firebase-blueprint.json) ---

export interface AppUser {
  id: string
  uid: string
  name: string
  email: string
  role: "employee" | "supervisor" | "hr" | "admin"
  department: string
  jobTitle: string
  status: "Active" | "Inactive"
  ethereumAddress?: string
  phoneNumber?: string
  address?: string
  emergencyContact?: string
  joinDate?: string
  dateAdded?: string
  createdAt?: string
  updatedAt?: string
}

export type AttendanceDutyMode = "office" | "field_work" | "emergency_callout"
export type AttendanceApprovalStatus = "not_required" | "pending" | "approved" | "rejected"

export interface DutyTimelineEvent {
  mode: AttendanceDutyMode
  timestamp: string
  location?: string | null
  latitude?: number | null
  longitude?: number | null
  note?: string | null
}

export function hasFieldDutySegment(
  record: Pick<AttendanceRecord, "dutyMode" | "status" | "clockOutMethod" | "dutyTimeline">,
): boolean {
  if (
    record.dutyMode === "field_work" ||
    record.dutyMode === "emergency_callout" ||
    record.status === "field_work" ||
    record.status === "emergency" ||
    record.clockOutMethod === "field"
  ) {
    return true
  }
  return Boolean(
    record.dutyTimeline?.some(
      (evt) => evt.mode === "field_work" || evt.mode === "emergency_callout",
    ),
  )
}

export interface SchedulePolicy {
  workStartTime: string
  workEndTime: string
  breakStartTime?: string
  breakEndTime?: string
  lateThreshold: string
  gracePeriod: string
  requireEmergencyApproval: boolean
}

export const DEFAULT_SCHEDULE_POLICY: SchedulePolicy = {
  workStartTime: "08:00",
  workEndTime: "17:00",
  breakStartTime: "12:00",
  breakEndTime: "13:00",
  lateThreshold: "15",
  gracePeriod: "5",
  requireEmergencyApproval: true,
}

export interface AttendanceRecord {
  id: string
  userId: string
  userName: string
  userEmail: string
  department: string
  date: string
  checkIn: string
  checkOut: string | null
  status: "in" | "field_work" | "emergency" | "break" | "overtime" | "out" | "present" | "absent" | "late" | "leave"
  dutyMode?: AttendanceDutyMode
  dutyTimeline?: DutyTimelineEvent[]
  totalBreakTime: number
  overtime: number
  breakStartTime?: string | null
  overtimeStartTime?: string | null
  location?: string | null
  latitude?: number | null
  longitude?: number | null
  checkOutLocation?: string | null
  checkOutLatitude?: number | null
  checkOutLongitude?: number | null
  clockOutMethod?: "office" | "field" | null
  faultNote?: string | null
  approvalStatus?: AttendanceApprovalStatus
  approvedBy?: string | null
  approvalComment?: string | null
  blockchainHash?: string | null
  txHash?: string | null
  checkOutHash?: string | null
  checkOutTxHash?: string | null
  verified: boolean
  createdAt?: string
  updatedAt?: string
}

export interface LeaveApplication {
  id: string
  userId: string
  userName: string
  department: string
  leaveType: string
  startDate: string
  endDate: string
  days: number
  reason: string
  status: "pending" | "approved" | "rejected"
  reviewComment?: string | null
  reviewedBy?: string | null
  createdAt?: string
  updatedAt?: string
}

export interface IssueRecord {
  id: string
  reporterId: string
  reporterName: string
  department: string
  issueType: string
  title: string
  description: string
  status: "pending" | "in-progress" | "solved" | "closed"
  priority: "low" | "medium" | "high"
  notes: string
  createdAt?: string
  updatedAt?: string
}

export interface BulletinRecord {
  id: string
  title: string
  content: string
  priority: "low" | "medium" | "high"
  authorId: string
  authorName: string
  createdAt?: string
  updatedAt?: string
}

export interface PayrollRecord {
  id: string
  month: string
  department: string
  status: "draft" | "finalized" | "processed"
  totalAmount: number
  employeeCount: number
  createdBy: string
  createdAt?: string
  updatedAt?: string
}

export interface AuditLogRecord {
  id: string
  eventType: string
  description: string
  userId: string
  userEmail: string
  userName: string
  userRole: string
  createdAt: string
}

// --- Helpers ---

function toIsoString(value: unknown): string {
  if (!value) return new Date().toISOString()
  if (typeof value === "string") return value
  if (typeof value === "object" && value !== null && "toDate" in value && typeof (value as Timestamp).toDate === "function") {
    return (value as Timestamp).toDate().toISOString()
  }
  return new Date().toISOString()
}

function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, "")
}

async function computeRecordHash(payload: Record<string, unknown>): Promise<string> {
  const text = JSON.stringify(payload)
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoded = new TextEncoder().encode(text)
    const digest = await crypto.subtle.digest("SHA-256", encoded)
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
    return `0x${hex}`
  }
  return `0x${Array.from(text).reduce((acc, ch) => ((acc << 5) - acc + ch.charCodeAt(0)) >>> 0, 0).toString(16).padStart(64, "0")}`
}

async function expressFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string> | undefined),
  }
  if (expressAccessToken) {
    headers.Authorization = `Bearer ${expressAccessToken}`
  }

  const response = await fetch(`/api/express/${path.replace(/^\/+/, "")}`, {
    ...init,
    headers,
    credentials: "include",
  })

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`)
  }
  return data as T
}

function normalizeUserDoc(id: string, data: Record<string, any>): AppUser {
  const created = toIsoString(data.createdAt)
  const rawRole = (["employee", "supervisor", "hr", "admin"].includes(data.role)
    ? data.role
    : "employee") as AppUser["role"]
  const aligned = normalizeUserRoleAndDepartment(rawRole, data.department)
  return {
    id,
    uid: String(data.uid || id),
    name: String(data.name || "Unknown User"),
    email: String(data.email || ""),
    role: aligned.role,
    department: aligned.department,
    jobTitle: String(data.jobTitle || "Staff"),
    status: data.status === "Inactive" ? "Inactive" : "Active",
    ethereumAddress: data.ethereumAddress || "",
    phoneNumber: data.phoneNumber || "",
    address: data.address || "",
    emergencyContact: data.emergencyContact || "",
    joinDate: data.joinDate || created.split("T")[0],
    dateAdded: created.split("T")[0],
    createdAt: created,
    updatedAt: toIsoString(data.updatedAt),
  }
}

// --- Authentication (Express mode) ---

export async function login(email: string, password: string): Promise<{ user: AppUser; token?: string }> {
  if (isExpressMode()) {
    const result = await expressFetch<{ user: AppUser; token: string }>("auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    })
    setExpressToken(result.token)
    return {
      user: normalizeUserDoc(String(result.user.id), result.user),
      token: result.token,
    }
  }
  throw new Error("Please sign in with Google to access the cloud database.")
}

export async function registerUser(userData: {
  email: string
  password: string
  name: string
  role?: string
  department?: string
  jobTitle?: string
}): Promise<{ user: AppUser; token?: string }> {
  if (isExpressMode()) {
    const result = await expressFetch<{ user: AppUser; token: string }>("auth/register", {
      method: "POST",
      body: JSON.stringify(userData),
    })
    setExpressToken(result.token)
    return {
      user: normalizeUserDoc(String(result.user.id), result.user),
      token: result.token,
    }
  }
  throw new Error("Account registration uses Google Sign-In in cloud database mode.")
}

export async function logout(): Promise<void> {
  setExpressToken(null)
  await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {})
}

// --- Users (Single Source of Truth) ---

const inFlightProfileSyncs = new Map<string, Promise<AppUser>>()

export async function syncCurrentUserProfile(
  firebaseUser: FirebaseUser,
  initialProfile?: { name?: string; department?: string; jobTitle?: string },
): Promise<AppUser> {
  const uid = firebaseUser.uid
  const existingPromise = inFlightProfileSyncs.get(uid)
  if (existingPromise) {
    return existingPromise
  }

  const syncPromise = (async (): Promise<AppUser> => {
    const userPath = `users/${uid}`
    const db = getFirebaseDb()
    const ref = doc(db, "users", uid)
    const email = (firebaseUser.email || `${uid}@users.local`).trim().toLowerCase().slice(0, 200)
    const displayName =
      (initialProfile?.name || firebaseUser.displayName || email.split("@")[0] || "Staff Member").trim().slice(0, 120) ||
      "Staff Member"

    try {
      const existingSnap = await getDoc(ref)

      // Look for an Admin/HR pre-provisioned account (`usr_...`) matching this user's verified email
      let preProvisionedDoc: { id: string; data: Record<string, any> } | null = null
      if (firebaseUser.email && firebaseUser.emailVerified) {
        try {
          const emailSnap = await getDocs(
            query(collection(db, "users"), where("email", "==", email), limit(5)),
          )
          const match = emailSnap.docs.find((d) => d.id !== uid && d.id.startsWith("usr_"))
          if (match) {
            preProvisionedDoc = { id: match.id, data: match.data() }
          }
        } catch (lookupError) {
          console.warn("Pre-provisioned account lookup skipped:", lookupError)
        }
      }

      // Case 1: User already has a `users/{uid}` doc AND also has an unclaimed `usr_...` record from Admin Add User -> merge & clean up atomically
      if (existingSnap.exists()) {
        if (preProvisionedDoc) {
          const existingData = existingSnap.data()
          const pre = preProvisionedDoc.data
          const isBootstrappedAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL && firebaseUser.emailVerified === true
          // Never demote the bootstrapped admin
          if (!isBootstrappedAdmin) {
            const batch = writeBatch(db)
            batch.update(ref, {
              name: (String(pre.name || existingData.name || displayName)).trim().slice(0, 120),
              role: ["employee", "supervisor", "hr", "admin"].includes(pre.role) ? pre.role : existingData.role,
              department: (String(pre.department || existingData.department || "General")).trim().slice(0, 80),
              jobTitle: (String(pre.jobTitle || existingData.jobTitle || "Staff")).trim().slice(0, 80),
              status: pre.status === "Inactive" ? "Inactive" : "Active",
              phoneNumber: String(existingData.phoneNumber || pre.phoneNumber || "").slice(0, 40),
              address: String(existingData.address || pre.address || "").slice(0, 200),
              emergencyContact: String(existingData.emergencyContact || pre.emergencyContact || "").slice(0, 120),
              joinDate: String(pre.joinDate || existingData.joinDate || new Date().toISOString().split("T")[0]).slice(0, 40),
              ethereumAddress: String(existingData.ethereumAddress || pre.ethereumAddress || "").slice(0, 100),
              claimedFromId: preProvisionedDoc.id,
              updatedAt: serverTimestamp(),
            })
            batch.delete(doc(db, "users", preProvisionedDoc.id))
            await batch.commit()
            const mergedSnap = await getDoc(ref)
            if (mergedSnap.exists()) {
              return normalizeUserDoc(mergedSnap.id, mergedSnap.data())
            }
          }
        }
        const existingData = existingSnap.data()
        const existingRole = (["employee", "supervisor", "hr", "admin"].includes(existingData.role)
          ? existingData.role
          : "employee") as AppUser["role"]
        const alignedExisting = normalizeUserRoleAndDepartment(existingRole, existingData.department)
        // Automatically persist canonical department alignment for existing Admin/HR profiles on sign-in
        if (alignedExisting.changed && (existingRole === "admin" || existingRole === "hr")) {
          await updateDoc(ref, {
            department: alignedExisting.department.slice(0, 80),
            updatedAt: serverTimestamp(),
          }).catch(() => {})
        }
        return normalizeUserDoc(existingSnap.id, existingData)
      }

      // Case 2: First sign-in for an Admin/HR pre-provisioned account -> atomically claim into `users/{uid}` and remove the `usr_...` placeholder
      if (preProvisionedDoc) {
        const pre = preProvisionedDoc.data
        const claimedPayload = {
          uid,
          email,
          name: (String(pre.name || displayName)).trim().slice(0, 120) || displayName,
          role: (["employee", "supervisor", "hr", "admin"].includes(pre.role) ? pre.role : "employee") as AppUser["role"],
          department: (String(pre.department || "General")).trim().slice(0, 80) || "General",
          jobTitle: (String(pre.jobTitle || "Staff")).trim().slice(0, 80) || "Staff",
          status: pre.status === "Inactive" ? "Inactive" : "Active",
          ethereumAddress: String(pre.ethereumAddress || "").slice(0, 100),
          phoneNumber: String(pre.phoneNumber || "").slice(0, 40),
          address: String(pre.address || "").slice(0, 200),
          emergencyContact: String(pre.emergencyContact || "").slice(0, 120),
          joinDate: String(pre.joinDate || new Date().toISOString().split("T")[0]).slice(0, 40),
          claimedFromId: preProvisionedDoc.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }

        try {
          const batch = writeBatch(db)
          batch.set(ref, claimedPayload)
          batch.delete(doc(db, "users", preProvisionedDoc.id))
          await batch.commit()
          const claimedSnap = await getDoc(ref)
          return normalizeUserDoc(uid, claimedSnap.data() || claimedPayload)
        } catch (claimError) {
          const raceSnap = await getDoc(ref).catch(() => null)
          if (raceSnap && raceSnap.exists()) {
            return normalizeUserDoc(raceSnap.id, raceSnap.data())
          }
          throw claimError
        }
      }

      // Case 3: Brand-new self-registered user
      const isBootstrappedAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL && firebaseUser.emailVerified === true
      const defaultRole: AppUser["role"] = isBootstrappedAdmin ? "admin" : "employee"

      const payload = {
        uid,
        email,
        name: displayName,
        role: defaultRole,
        department: (
          normalizeDepartmentName(initialProfile?.department) ||
          (isBootstrappedAdmin ? "Information Technology (IT)" : "Engineering")
        ).slice(0, 80),
        jobTitle: (initialProfile?.jobTitle?.trim() || (isBootstrappedAdmin ? "System Administrator" : "Staff")).slice(0, 80),
        status: "Active",
        ethereumAddress: "",
        phoneNumber: "",
        address: "",
        emergencyContact: "",
        joinDate: new Date().toISOString().split("T")[0],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }

      try {
        await setDoc(ref, payload)
      } catch (createError) {
        // If another tab or auth listener created the profile milliseconds earlier,
        // re-reading the newly created doc succeeds instead of failing as an immutable-field update.
        const raceSnap = await getDoc(ref).catch(() => null)
        if (raceSnap && raceSnap.exists()) {
          return normalizeUserDoc(raceSnap.id, raceSnap.data())
        }
        throw createError
      }

      const createdSnap = await getDoc(ref)
      return normalizeUserDoc(uid, createdSnap.data() || payload)
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath)
    }
  })()

  inFlightProfileSyncs.set(uid, syncPromise)
  try {
    return await syncPromise
  } finally {
    inFlightProfileSyncs.delete(uid)
  }
}

export async function getUsers(currentUser?: AppUser | null): Promise<AppUser[]> {
  if (isExpressMode()) {
    const res = await expressFetch<{ users: any[] }>("users")
    return (res.users || []).map((u) => normalizeUserDoc(String(u.id), u))
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) return []

  const path = "users"
  try {
    const isPrivileged = currentUser ? ["admin", "hr", "supervisor"].includes(currentUser.role) : false
    const q = isPrivileged
      ? query(collection(getFirebaseDb(), path), orderBy("createdAt", "desc"), limit(100))
      : query(collection(getFirebaseDb(), path), where("uid", "==", uid), limit(1))
    const snap = await getDocs(q)
    return snap.docs.map((d) => normalizeUserDoc(d.id, d.data()))
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path)
  }
}

export async function getUserById(userId: string): Promise<AppUser | null> {
  if (isExpressMode()) {
    const users = await getUsers()
    return users.find((u) => u.id === userId || u.uid === userId) || null
  }
  const path = `users/${userId}`
  try {
    const snap = await getDoc(doc(getFirebaseDb(), "users", userId))
    if (!snap.exists()) return null
    return normalizeUserDoc(snap.id, snap.data())
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path)
  }
}

export async function createUser(userData: {
  name: string
  email: string
  department: string
  jobTitle: string
  role: string
  password?: string
  status?: "Active" | "Inactive"
}): Promise<AppUser> {
  if (isExpressMode()) {
    const res = await expressFetch<{ user: any }>("users", {
      method: "POST",
      body: JSON.stringify(userData),
    })
    return normalizeUserDoc(String(res.user.id), res.user)
  }

  const db = getFirebaseDb()
  const normalizedEmail = userData.email.trim().toLowerCase().slice(0, 200)
  const trimmedName = userData.name.trim().slice(0, 120)
  const allowedRole = (["employee", "supervisor", "hr", "admin"].includes(userData.role)
    ? userData.role
    : "employee") as AppUser["role"]
  const alignedCreate = normalizeUserRoleAndDepartment(
    allowedRole,
    normalizeDepartmentName(userData.department) || "Engineering",
  )
  const trimmedDepartment = alignedCreate.department.slice(0, 80)
  const trimmedJobTitle = (userData.jobTitle || "Staff").trim().slice(0, 80)
  const trimmedPassword = (userData.password || "").trim()
  const allowedStatus = userData.status === "Inactive" ? "Inactive" : "Active"

  if (trimmedPassword && trimmedPassword.length < 8) {
    throw new Error("Temporary password must be at least 8 characters long.")
  }

  // Check if a Firestore record with this email already exists.
  let legacyPlaceholderId: string | null = null
  try {
    const existingByEmail = await getDocs(
      query(collection(db, "users"), where("email", "==", normalizedEmail), limit(5)),
    )
    if (!existingByEmail.empty) {
      const realAuthDoc = existingByEmail.docs.find((d) => !d.id.startsWith("usr_"))
      if (realAuthDoc) {
        return await updateUser(realAuthDoc.id, {
          name: trimmedName,
          email: normalizedEmail,
          role: allowedRole,
          department: trimmedDepartment,
          jobTitle: trimmedJobTitle,
          status: allowedStatus,
        })
      }
      // Only a legacy usr_ placeholder exists. If no password was supplied, update it in place.
      if (!trimmedPassword) {
        return await updateUser(existingByEmail.docs[0].id, {
          name: trimmedName,
          email: normalizedEmail,
          role: allowedRole,
          department: trimmedDepartment,
          jobTitle: trimmedJobTitle,
          status: allowedStatus,
        })
      }
      // If a temporary password IS supplied, we will upgrade this legacy placeholder to a real Auth UID doc.
      legacyPlaceholderId = existingByEmail.docs[0].id
    }
  } catch (lookupError) {
    console.warn("Existing user email check skipped:", lookupError)
  }

  // Provision real Firebase Auth login using an isolated secondary app when a temporary password is provided
  let provisioned: Awaited<ReturnType<typeof provisionEmailPasswordAccount>> | null = null
  if (trimmedPassword) {
    provisioned = await provisionEmailPasswordAccount(normalizedEmail, trimmedPassword, trimmedName)
  }

  const newUid = provisioned ? provisioned.uid : makeSafeId("usr")
  const path = `users/${newUid}`

  const payload = {
    uid: newUid,
    email: normalizedEmail,
    name: trimmedName,
    role: allowedRole,
    department: trimmedDepartment,
    jobTitle: trimmedJobTitle,
    status: allowedStatus,
    ethereumAddress: "",
    phoneNumber: "",
    address: "",
    emergencyContact: "",
    joinDate: new Date().toISOString().split("T")[0],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  try {
    await setDoc(doc(db, "users", newUid), payload)
    if (legacyPlaceholderId && legacyPlaceholderId !== newUid) {
      await deleteDoc(doc(db, "users", legacyPlaceholderId)).catch(() => {})
    }
    return normalizeUserDoc(newUid, {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
  } catch (error) {
    if (provisioned) {
      await provisioned.rollback()
    }
    handleFirestoreError(error, OperationType.CREATE, path)
  } finally {
    if (provisioned) {
      await provisioned.cleanup()
    }
  }
}

export async function updateUser(
  userId: string,
  updates: Partial<Pick<AppUser, "name" | "email" | "department" | "jobTitle" | "role" | "status" | "phoneNumber" | "address" | "emergencyContact" | "joinDate" | "ethereumAddress">>,
): Promise<AppUser> {
  if (isExpressMode()) {
    const res = await expressFetch<{ user: any }>(`users/${encodeURIComponent(userId)}`, {
      method: "PUT",
      body: JSON.stringify(updates),
    })
    return normalizeUserDoc(String(res.user.id), res.user)
  }

  const path = `users/${userId}`
  const cleanUpdates: Record<string, unknown> = { updatedAt: serverTimestamp() }
  if (updates.name !== undefined) cleanUpdates.name = updates.name.trim().slice(0, 120)
  if (updates.email !== undefined) cleanUpdates.email = updates.email.trim().toLowerCase().slice(0, 200)
  if (updates.department !== undefined) {
    cleanUpdates.department = (normalizeDepartmentName(updates.department) || updates.department.trim()).slice(0, 80)
  }
  if (updates.jobTitle !== undefined) cleanUpdates.jobTitle = updates.jobTitle.trim().slice(0, 80)
  if (updates.role !== undefined && ["employee", "supervisor", "hr", "admin"].includes(updates.role)) {
    cleanUpdates.role = updates.role
  }
  if (updates.status !== undefined && ["Active", "Inactive"].includes(updates.status)) {
    cleanUpdates.status = updates.status
  }
  if (updates.phoneNumber !== undefined) cleanUpdates.phoneNumber = updates.phoneNumber.trim().slice(0, 40)
  if (updates.address !== undefined) cleanUpdates.address = updates.address.trim().slice(0, 200)
  if (updates.emergencyContact !== undefined) cleanUpdates.emergencyContact = updates.emergencyContact.trim().slice(0, 120)
  if (updates.joinDate !== undefined) cleanUpdates.joinDate = updates.joinDate.trim().slice(0, 40)
  if (updates.ethereumAddress !== undefined) cleanUpdates.ethereumAddress = updates.ethereumAddress.trim().slice(0, 100)

  try {
    const ref = doc(getFirebaseDb(), "users", userId)
    await updateDoc(ref, cleanUpdates)
    const snap = await getDoc(ref)
    return normalizeUserDoc(userId, snap.data() || cleanUpdates)
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path)
  }
}

export async function deleteUser(userId: string): Promise<void> {
  if (isExpressMode()) {
    await expressFetch(`users/${encodeURIComponent(userId)}`, { method: "DELETE" })
    return
  }

  const path = `users/${userId}`
  try {
    await deleteDoc(doc(getFirebaseDb(), "users", userId))
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path)
  }
}

// --- Attendance ---

function sanitizeDutyTimeline(raw: unknown): DutyTimelineEvent[] {
  if (!Array.isArray(raw)) return []
  const cleaned: DutyTimelineEvent[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const rec = item as Record<string, unknown>
    const rawMode = rec.mode
    const mode: AttendanceDutyMode =
      rawMode === "field_work" || rawMode === "emergency_callout" || rawMode === "office"
        ? rawMode
        : "office"
    const timestamp = normalizeIsoTimestamp(typeof rec.timestamp === "string" ? rec.timestamp : null)
    if (!timestamp) continue
    const loc = typeof rec.location === "string" ? rec.location.trim().slice(0, 120) : ""
    const pair = normalizeCoordinatePair(
      rec.latitude as number | string | null | undefined,
      rec.longitude as number | string | null | undefined,
    )
    const note = typeof rec.note === "string" ? rec.note.trim().slice(0, 300) : ""
    cleaned.push({
      mode,
      timestamp,
      location: loc || null,
      latitude: pair.lat,
      longitude: pair.lng,
      note: note || null,
    })
    if (cleaned.length >= 20) break
  }
  return cleaned
}

function normalizeAttendanceDoc(id: string, data: Record<string, any>): AttendanceRecord {
  const dutyTimeline = sanitizeDutyTimeline(data.dutyTimeline)
  return {
    id,
    userId: String(data.userId || ""),
    userName: String(data.userName || data.user?.name || "Employee"),
    userEmail: String(data.userEmail || data.user?.email || ""),
    department: String(data.department || data.user?.department || "General"),
    date: String(data.date || new Date().toISOString().split("T")[0]),
    checkIn: toIsoString(data.checkIn),
    checkOut: data.checkOut ? toIsoString(data.checkOut) : null,
    status: data.status || "in",
    dutyMode: data.dutyMode || (data.status === "field_work" ? "field_work" : data.status === "emergency" ? "emergency_callout" : "office"),
    dutyTimeline,
    totalBreakTime: Number(data.totalBreakTime) || 0,
    overtime: Number(data.overtime) || 0,
    breakStartTime: data.breakStartTime ? toIsoString(data.breakStartTime) : null,
    overtimeStartTime: data.overtimeStartTime ? toIsoString(data.overtimeStartTime) : null,
    location: data.location || null,
    latitude: typeof data.latitude === "number" ? data.latitude : null,
    longitude: typeof data.longitude === "number" ? data.longitude : null,
    checkOutLocation: data.checkOutLocation || null,
    checkOutLatitude: typeof data.checkOutLatitude === "number" ? data.checkOutLatitude : null,
    checkOutLongitude: typeof data.checkOutLongitude === "number" ? data.checkOutLongitude : null,
    clockOutMethod: data.clockOutMethod === "field" || data.clockOutMethod === "office" ? data.clockOutMethod : null,
    faultNote: data.faultNote || null,
    approvalStatus: data.approvalStatus || "not_required",
    approvedBy: data.approvedBy || null,
    approvalComment: data.approvalComment || null,
    blockchainHash: data.blockchainHash || null,
    txHash: data.txHash || null,
    checkOutHash: data.checkOutHash || null,
    checkOutTxHash: data.checkOutTxHash || null,
    verified: Boolean(data.verified),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  }
}

function clampCoord(val: number | string | null | undefined, min: number, max: number): number | null {
  if (val === null || val === undefined || val === "") return null
  const num = typeof val === "string" ? Number(val.trim()) : val
  if (typeof num !== "number" || !Number.isFinite(num)) return null
  if (num < min || num > max) return null
  return Math.round(num * 1_000_000) / 1_000_000
}

function normalizeCoordinatePair(
  lat: number | string | null | undefined,
  lng: number | string | null | undefined,
): { lat: number | null; lng: number | null } {
  const cleanLat = clampCoord(lat, -90, 90)
  const cleanLng = clampCoord(lng, -180, 180)
  if (cleanLat === null || cleanLng === null) {
    return { lat: null, lng: null }
  }
  return { lat: cleanLat, lng: cleanLng }
}

function normalizeIsoTimestamp(value: string | null | undefined, fallback?: string): string | null {
  if (value === null || value === undefined || value === "") {
    return fallback ?? null
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return fallback ?? null
  }
  return parsed.toISOString()
}

async function anchorHashToSepolia(recordHash: string): Promise<string | null> {
  try {
    const idToken = await getFirebaseAuth().currentUser?.getIdToken()
    if (!idToken) return null
    const anchorRes = await fetch("/api/blockchain/anchor", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ recordHash }),
    })
    if (anchorRes.ok) {
      const anchorData = await anchorRes.json()
      if (typeof anchorData?.txHash === "string" && anchorData.txHash.startsWith("0x")) {
        return anchorData.txHash.slice(0, 66)
      }
    }
  } catch {
    // Gracefully stay in off-chain SHA-256 mode if anchoring is unavailable
  }
  return null
}

export async function getSchedulePolicy(): Promise<SchedulePolicy> {
  return getSettings<SchedulePolicy>("schedule", DEFAULT_SCHEDULE_POLICY)
}

export async function getAttendanceRecords(options?: {
  userId?: string
  date?: string
  allUsers?: boolean
}): Promise<{ records: AttendanceRecord[] }> {
  if (isExpressMode()) {
    const params = new URLSearchParams()
    if (options?.userId) params.set("userId", options.userId)
    if (options?.date) params.set("date", options.date)
    const qs = params.toString() ? `?${params.toString()}` : ""
    const res = await expressFetch<{ records: any[] }>(`attendance${qs}`)
    return { records: (res.records || []).map((r) => normalizeAttendanceDoc(String(r.id), r)) }
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) return { records: [] }

  const path = "attendance"
  try {
    const constraints = []
    if (!options?.allUsers) {
      constraints.push(where("userId", "==", options?.userId || uid))
    } else if (options?.userId) {
      constraints.push(where("userId", "==", options.userId))
    }
    if (options?.date) {
      constraints.push(where("date", "==", options.date))
    }
    constraints.push(limit(100))

    const snap = await getDocs(query(collection(getFirebaseDb(), path), ...constraints))
    const records = snap.docs
      .map((d) => normalizeAttendanceDoc(d.id, d.data()))
      .sort((a, b) => new Date(b.checkIn).getTime() - new Date(a.checkIn).getTime())
    return { records }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path)
  }
}

export async function recordAttendance(attendanceData: {
  id?: string
  userId?: string
  userName?: string
  userEmail?: string
  department?: string
  date?: string
  checkIn?: string
  checkOut?: string | null
  status?: AttendanceRecord["status"]
  dutyMode?: AttendanceDutyMode
  dutyTimeline?: DutyTimelineEvent[]
  totalBreakTime?: number
  overtime?: number
  breakStartTime?: string | null
  overtimeStartTime?: string | null
  location?: string | null
  latitude?: number | null
  longitude?: number | null
  checkOutLocation?: string | null
  checkOutLatitude?: number | null
  checkOutLongitude?: number | null
  clockOutMethod?: "office" | "field" | null
  faultNote?: string | null
  approvalStatus?: AttendanceApprovalStatus
}): Promise<{ record: AttendanceRecord }> {
  if (isExpressMode()) {
    if (attendanceData.id) {
      const res = await expressFetch<{ record: any }>(`attendance/${encodeURIComponent(attendanceData.id)}`, {
        method: "PUT",
        body: JSON.stringify(attendanceData),
      })
      return { record: normalizeAttendanceDoc(String(res.record.id), res.record) }
    }
    const res = await expressFetch<{ record: any }>("attendance", {
      method: "POST",
      body: JSON.stringify(attendanceData),
    })
    return { record: normalizeAttendanceDoc(String(res.record.id), res.record) }
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) throw new Error("You must be signed in to record attendance.")

  if (attendanceData.id) {
    const path = `attendance/${attendanceData.id}`
    const updates: Record<string, unknown> = { updatedAt: serverTimestamp() }

    const normalizedCheckOut =
      attendanceData.checkOut !== undefined
        ? normalizeIsoTimestamp(attendanceData.checkOut, attendanceData.checkOut ? new Date().toISOString() : undefined)
        : undefined
    if (normalizedCheckOut !== undefined) {
      updates.checkOut = normalizedCheckOut
    }

    if (attendanceData.status !== undefined) updates.status = attendanceData.status
    if (
      attendanceData.dutyMode === "office" ||
      attendanceData.dutyMode === "field_work" ||
      attendanceData.dutyMode === "emergency_callout"
    ) {
      updates.dutyMode = attendanceData.dutyMode
    }
    if (attendanceData.dutyTimeline !== undefined) {
      updates.dutyTimeline = sanitizeDutyTimeline(attendanceData.dutyTimeline)
    }
    if (attendanceData.totalBreakTime !== undefined)
      updates.totalBreakTime = Math.max(0, Math.min(604800, Math.round(Number(attendanceData.totalBreakTime) || 0)))
    if (attendanceData.overtime !== undefined)
      updates.overtime = Math.max(0, Math.min(604800, Math.round(Number(attendanceData.overtime) || 0)))
    if (attendanceData.breakStartTime !== undefined) {
      updates.breakStartTime = normalizeIsoTimestamp(attendanceData.breakStartTime)
    }
    if (attendanceData.overtimeStartTime !== undefined) {
      updates.overtimeStartTime = normalizeIsoTimestamp(attendanceData.overtimeStartTime)
    }
    if (attendanceData.location !== undefined) {
      const trimmed = attendanceData.location?.trim() || ""
      updates.location = trimmed ? trimmed.slice(0, 120) : null
    }
    if (attendanceData.latitude !== undefined || attendanceData.longitude !== undefined) {
      const pair = normalizeCoordinatePair(attendanceData.latitude, attendanceData.longitude)
      updates.latitude = pair.lat
      updates.longitude = pair.lng
    }
    if (attendanceData.checkOutLocation !== undefined) {
      const trimmed = attendanceData.checkOutLocation?.trim() || ""
      updates.checkOutLocation = trimmed ? trimmed.slice(0, 120) : null
    }
    if (attendanceData.checkOutLatitude !== undefined || attendanceData.checkOutLongitude !== undefined) {
      const outPair = normalizeCoordinatePair(attendanceData.checkOutLatitude, attendanceData.checkOutLongitude)
      updates.checkOutLatitude = outPair.lat
      updates.checkOutLongitude = outPair.lng
    }
    if (attendanceData.clockOutMethod !== undefined) {
      updates.clockOutMethod =
        attendanceData.clockOutMethod === "field" || attendanceData.clockOutMethod === "office"
          ? attendanceData.clockOutMethod
          : null
    }
    if (attendanceData.faultNote !== undefined) {
      const trimmed = attendanceData.faultNote?.trim() || ""
      updates.faultNote = trimmed ? trimmed.slice(0, 300) : null
    }

    const timelineHasField =
      Array.isArray(updates.dutyTimeline) &&
      (updates.dutyTimeline as DutyTimelineEvent[]).some(
        (evt) => evt.mode === "field_work" || evt.mode === "emergency_callout",
      )

    // Move record into Pending Approval once the worker completes Field Clock-Out or any shift with a mid-shift field segment
    if (
      normalizedCheckOut &&
      (updates.clockOutMethod === "field" || timelineHasField || attendanceData.approvalStatus === "pending")
    ) {
      updates.approvalStatus = "pending"
    } else if (attendanceData.approvalStatus === "pending") {
      updates.approvalStatus = "pending"
    }

    // Anchor check-out timestamp, mid-shift duty timeline, and field GPS coordinates on Ethereum Sepolia when closing a shift
    if (normalizedCheckOut) {
      const checkOutHash = await computeRecordHash({
        recordId: attendanceData.id,
        userId: uid,
        checkOut: normalizedCheckOut,
        clockOutMethod: updates.clockOutMethod || "office",
        checkOutLocation: updates.checkOutLocation || null,
        checkOutLatitude: updates.checkOutLatitude ?? null,
        checkOutLongitude: updates.checkOutLongitude ?? null,
        dutyTimeline: updates.dutyTimeline || null,
        totalBreakTime: updates.totalBreakTime ?? 0,
        overtime: updates.overtime ?? 0,
      })
      const checkOutTxHash = await anchorHashToSepolia(checkOutHash)
      updates.checkOutHash = checkOutHash
      updates.checkOutTxHash = checkOutTxHash
    }

    try {
      const ref = doc(getFirebaseDb(), "attendance", attendanceData.id)
      await updateDoc(ref, updates)
      const snap = await getDoc(ref)
      return { record: normalizeAttendanceDoc(attendanceData.id, snap.data() || updates) }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path)
    }
  }

  const recordId = makeSafeId("att")
  const path = `attendance/${recordId}`
  const checkInIso = normalizeIsoTimestamp(attendanceData.checkIn, new Date().toISOString()) || new Date().toISOString()
  const dateStr =
    attendanceData.date && /^\d{4}-\d{2}-\d{2}$/.test(attendanceData.date)
      ? attendanceData.date
      : checkInIso.split("T")[0]
  const targetUserId = attendanceData.userId || uid
  const dutyMode: AttendanceDutyMode =
    attendanceData.dutyMode ||
    (attendanceData.status === "field_work"
      ? "field_work"
      : attendanceData.status === "emergency"
        ? "emergency_callout"
        : "office")
  const status: AttendanceRecord["status"] =
    attendanceData.status ||
    (dutyMode === "field_work" ? "field_work" : dutyMode === "emergency_callout" ? "emergency" : "in")
  const trimmedLocation = attendanceData.location?.trim() || ""
  const cleanLocation = trimmedLocation ? trimmedLocation.slice(0, 120) : null
  const inPair = normalizeCoordinatePair(attendanceData.latitude, attendanceData.longitude)
  const trimmedFaultNote = attendanceData.faultNote?.trim() || ""
  const cleanFaultNote = trimmedFaultNote ? trimmedFaultNote.slice(0, 300) : null

  // Shifts stay Active during the workday and move into Pending Approval upon Field Clock-Out
  const approvalStatus: AttendanceApprovalStatus = "not_required"

  const integrityHash = await computeRecordHash({
    userId: targetUserId,
    date: dateStr,
    checkIn: checkInIso,
    dutyMode,
    location: cleanLocation,
    latitude: inPair.lat,
    longitude: inPair.lng,
  })

  const txHash = await anchorHashToSepolia(integrityHash)

  const initialTimeline: DutyTimelineEvent[] =
    attendanceData.dutyTimeline && attendanceData.dutyTimeline.length > 0
      ? sanitizeDutyTimeline(attendanceData.dutyTimeline)
      : [
          {
            mode: dutyMode,
            timestamp: checkInIso,
            location: cleanLocation,
            latitude: inPair.lat,
            longitude: inPair.lng,
            note: cleanFaultNote,
          },
        ]

  const payload = {
    userId: targetUserId,
    userName: (attendanceData.userName || getFirebaseAuth().currentUser?.displayName || "Employee").slice(0, 120),
    userEmail: (attendanceData.userEmail || getFirebaseAuth().currentUser?.email || "").slice(0, 200),
    department: (attendanceData.department || "General").slice(0, 80),
    date: dateStr,
    checkIn: checkInIso,
    checkOut: normalizeIsoTimestamp(attendanceData.checkOut),
    status,
    dutyMode,
    dutyTimeline: initialTimeline,
    totalBreakTime: Math.max(0, Math.min(604800, Math.round(Number(attendanceData.totalBreakTime) || 0))),
    overtime: Math.max(0, Math.min(604800, Math.round(Number(attendanceData.overtime) || 0))),
    breakStartTime: normalizeIsoTimestamp(attendanceData.breakStartTime),
    overtimeStartTime: normalizeIsoTimestamp(attendanceData.overtimeStartTime),
    location: cleanLocation,
    latitude: inPair.lat,
    longitude: inPair.lng,
    checkOutLocation: null,
    checkOutLatitude: null,
    checkOutLongitude: null,
    clockOutMethod: null,
    faultNote: cleanFaultNote,
    approvalStatus,
    approvedBy: null,
    approvalComment: null,
    blockchainHash: integrityHash,
    txHash,
    checkOutHash: null,
    checkOutTxHash: null,
    verified: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  try {
    await setDoc(doc(getFirebaseDb(), "attendance", recordId), payload)
    return { record: normalizeAttendanceDoc(recordId, { ...payload, createdAt: checkInIso, updatedAt: checkInIso }) }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path)
  }
}

export async function reviewAttendanceApproval(
  recordId: string,
  decision: "approved" | "rejected",
  comment: string,
  reviewerName: string,
): Promise<{ record: AttendanceRecord }> {
  if (isExpressMode()) {
    const res = await expressFetch<{ record: any }>(`attendance/${encodeURIComponent(recordId)}`, {
      method: "PUT",
      body: JSON.stringify({
        approvalStatus: decision,
        approvalComment: comment.slice(0, 300),
      }),
    })
    return { record: normalizeAttendanceDoc(String(res.record.id), res.record) }
  }

  const path = `attendance/${recordId}`
  try {
    const ref = doc(getFirebaseDb(), "attendance", recordId)
    await updateDoc(ref, {
      approvalStatus: decision,
      approvedBy: (reviewerName || "Supervisor").slice(0, 120),
      approvalComment: comment.trim() ? comment.trim().slice(0, 300) : null,
      updatedAt: serverTimestamp(),
    })
    const snap = await getDoc(ref)
    return { record: normalizeAttendanceDoc(recordId, snap.data() || {}) }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path)
  }
}

export const reviewEmergencyCallout = reviewAttendanceApproval

// --- Leave Applications ---

function normalizeLeaveDoc(id: string, data: Record<string, any>): LeaveApplication {
  return {
    id,
    userId: String(data.userId || ""),
    userName: String(data.userName || data.user?.name || "Employee"),
    department: String(data.department || data.user?.department || "General"),
    leaveType: String(data.leaveType || data.type || "Annual Leave"),
    startDate: String(data.startDate || "").split("T")[0],
    endDate: String(data.endDate || "").split("T")[0],
    days: Number(data.days) || 1,
    reason: String(data.reason || ""),
    status: (["pending", "approved", "rejected"].includes(String(data.status).toLowerCase())
      ? String(data.status).toLowerCase()
      : "pending") as LeaveApplication["status"],
    reviewComment: data.reviewComment || null,
    reviewedBy: data.reviewedBy || null,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  }
}

export async function getLeaveApplications(options?: {
  userId?: string
  status?: string
  allUsers?: boolean
}): Promise<{ applications: LeaveApplication[] }> {
  if (isExpressMode()) {
    const params = new URLSearchParams()
    if (options?.status) params.set("status", options.status)
    const qs = params.toString() ? `?${params.toString()}` : ""
    const res = await expressFetch<{ applications: any[] }>(`leave${qs}`)
    return { applications: (res.applications || []).map((a) => normalizeLeaveDoc(String(a.id), a)) }
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) return { applications: [] }

  const path = "leaveRequests"
  try {
    const constraints = []
    if (!options?.allUsers) {
      constraints.push(where("userId", "==", options?.userId || uid))
    }
    if (options?.status && options.status !== "all") {
      constraints.push(where("status", "==", options.status.toLowerCase()))
    }
    constraints.push(limit(100))

    const snap = await getDocs(query(collection(getFirebaseDb(), path), ...constraints))
    const applications = snap.docs
      .map((d) => normalizeLeaveDoc(d.id, d.data()))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
    return { applications }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path)
  }
}

export async function createLeaveApplication(leaveData: {
  userId?: string
  userName?: string
  department?: string
  leaveType: string
  startDate: string
  endDate: string
  days: number
  reason: string
}): Promise<{ application: LeaveApplication }> {
  if (isExpressMode()) {
    const res = await expressFetch<{ application: any }>("leave", {
      method: "POST",
      body: JSON.stringify(leaveData),
    })
    return { application: normalizeLeaveDoc(String(res.application.id), res.application) }
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) throw new Error("You must be signed in to submit a leave request.")

  const leaveId = makeSafeId("lv")
  const path = `leaveRequests/${leaveId}`
  const payload = {
    userId: uid,
    userName: (leaveData.userName || getFirebaseAuth().currentUser?.displayName || "Employee").slice(0, 120),
    department: (leaveData.department || "General").slice(0, 80),
    leaveType: leaveData.leaveType.trim().slice(0, 60),
    startDate: leaveData.startDate.slice(0, 10),
    endDate: leaveData.endDate.slice(0, 10),
    days: Math.max(1, Math.min(365, Number(leaveData.days) || 1)),
    reason: leaveData.reason.trim().slice(0, 500),
    status: "pending",
    reviewComment: null,
    reviewedBy: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  try {
    await setDoc(doc(getFirebaseDb(), "leaveRequests", leaveId), payload)
    const nowIso = new Date().toISOString()
    return { application: normalizeLeaveDoc(leaveId, { ...payload, createdAt: nowIso, updatedAt: nowIso }) }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path)
  }
}

export async function updateLeaveApplication(
  id: string,
  status: "approved" | "rejected",
  reviewComment?: string,
  reviewedBy?: string,
): Promise<{ application: LeaveApplication }> {
  if (isExpressMode()) {
    const res = await expressFetch<{ application: any }>(`leave/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify({ status, reviewComment }),
    })
    return { application: normalizeLeaveDoc(String(res.application.id), res.application) }
  }

  const path = `leaveRequests/${id}`
  try {
    const ref = doc(getFirebaseDb(), "leaveRequests", id)
    await updateDoc(ref, {
      status,
      reviewComment: (reviewComment || "").slice(0, 500),
      reviewedBy: (reviewedBy || getFirebaseAuth().currentUser?.displayName || "Reviewer").slice(0, 120),
      updatedAt: serverTimestamp(),
    })
    const snap = await getDoc(ref)
    return { application: normalizeLeaveDoc(id, snap.data() || { status }) }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path)
  }
}

// --- Issues ---

function normalizeIssueDoc(id: string, data: Record<string, any>): IssueRecord {
  return {
    id,
    reporterId: String(data.reporterId || ""),
    reporterName: String(data.reporterName || data.reporter?.name || "Employee"),
    department: String(data.department || data.reporter?.department || "General"),
    issueType: String(data.issueType || data.title || "General"),
    title: String(data.title || data.issueType || "Issue"),
    description: String(data.description || ""),
    status: (["pending", "in-progress", "solved", "closed"].includes(String(data.status).toLowerCase())
      ? String(data.status).toLowerCase()
      : "pending") as IssueRecord["status"],
    priority: (["low", "medium", "high"].includes(String(data.priority).toLowerCase())
      ? String(data.priority).toLowerCase()
      : "medium") as IssueRecord["priority"],
    notes: String(data.notes || ""),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  }
}

export async function getIssues(options?: { allUsers?: boolean }): Promise<{ issues: IssueRecord[] }> {
  if (isExpressMode()) {
    const res = await expressFetch<{ issues: any[] }>("issues")
    return { issues: (res.issues || []).map((i) => normalizeIssueDoc(String(i.id), i)) }
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) return { issues: [] }

  const path = "issues"
  try {
    const q = options?.allUsers
      ? query(collection(getFirebaseDb(), path), limit(100))
      : query(collection(getFirebaseDb(), path), where("reporterId", "==", uid), limit(100))
    const snap = await getDocs(q)
    const issues = snap.docs
      .map((d) => normalizeIssueDoc(d.id, d.data()))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
    return { issues }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path)
  }
}

export async function createIssue(issueData: {
  title?: string
  issueType: string
  description: string
  priority?: "low" | "medium" | "high"
  reporterName?: string
  department?: string
}): Promise<{ issue: IssueRecord }> {
  if (isExpressMode()) {
    const res = await expressFetch<{ issue: any }>("issues", {
      method: "POST",
      body: JSON.stringify(issueData),
    })
    return { issue: normalizeIssueDoc(String(res.issue.id), res.issue) }
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) throw new Error("You must be signed in to report an issue.")

  const issueId = makeSafeId("iss")
  const path = `issues/${issueId}`
  const payload = {
    reporterId: uid,
    reporterName: (issueData.reporterName || getFirebaseAuth().currentUser?.displayName || "Employee").slice(0, 120),
    department: (issueData.department || "General").slice(0, 80),
    issueType: issueData.issueType.trim().slice(0, 80),
    title: (issueData.title || issueData.issueType).trim().slice(0, 150),
    description: issueData.description.trim().slice(0, 2000),
    status: "pending",
    priority: issueData.priority || "medium",
    notes: "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  try {
    await setDoc(doc(getFirebaseDb(), "issues", issueId), payload)
    const nowIso = new Date().toISOString()
    return { issue: normalizeIssueDoc(issueId, { ...payload, createdAt: nowIso, updatedAt: nowIso }) }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path)
  }
}

export async function updateIssue(
  id: string,
  updates: { status?: IssueRecord["status"]; notes?: string; priority?: IssueRecord["priority"] },
): Promise<{ issue: IssueRecord }> {
  if (isExpressMode()) {
    const res = await expressFetch<{ issue: any }>(`issues/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(updates),
    })
    return { issue: normalizeIssueDoc(String(res.issue.id), res.issue) }
  }

  const path = `issues/${id}`
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() }
  if (updates.status) payload.status = updates.status
  if (updates.notes !== undefined) payload.notes = updates.notes.slice(0, 1000)
  if (updates.priority) payload.priority = updates.priority

  try {
    const ref = doc(getFirebaseDb(), "issues", id)
    await updateDoc(ref, payload)
    const snap = await getDoc(ref)
    return { issue: normalizeIssueDoc(id, snap.data() || payload) }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path)
  }
}

// --- Bulletins ---

function normalizeBulletinDoc(id: string, data: Record<string, any>): BulletinRecord {
  return {
    id,
    title: String(data.title || ""),
    content: String(data.content || ""),
    priority: (["low", "medium", "high"].includes(data.priority) ? data.priority : "medium") as BulletinRecord["priority"],
    authorId: String(data.authorId || ""),
    authorName: String(data.authorName || data.author?.name || "Admin"),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  }
}

export async function getBulletins(): Promise<{ bulletins: BulletinRecord[] }> {
  if (isExpressMode()) {
    const res = await expressFetch<{ bulletins: any[] }>("bulletins")
    return { bulletins: (res.bulletins || []).map((b) => normalizeBulletinDoc(String(b.id), b)) }
  }

  if (!getFirebaseAuth().currentUser) return { bulletins: [] }
  const path = "bulletins"
  try {
    const snap = await getDocs(
      query(
        collection(getFirebaseDb(), path),
        where("priority", "in", ["low", "medium", "high"]),
        limit(50),
      ),
    )
    const bulletins = snap.docs
      .map((d) => normalizeBulletinDoc(d.id, d.data()))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
    return { bulletins }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path)
  }
}

export async function createBulletin(bulletinData: {
  title: string
  content: string
  priority?: "low" | "medium" | "high"
  authorName?: string
}): Promise<{ bulletin: BulletinRecord }> {
  if (isExpressMode()) {
    const res = await expressFetch<{ bulletin: any }>("bulletins", {
      method: "POST",
      body: JSON.stringify(bulletinData),
    })
    return { bulletin: normalizeBulletinDoc(String(res.bulletin.id), res.bulletin) }
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) throw new Error("You must be signed in to create a bulletin.")

  const bulletinId = makeSafeId("blt")
  const path = `bulletins/${bulletinId}`
  const payload = {
    title: bulletinData.title.trim().slice(0, 150),
    content: bulletinData.content.trim().slice(0, 2000),
    priority: bulletinData.priority || "medium",
    authorId: uid,
    authorName: (bulletinData.authorName || getFirebaseAuth().currentUser?.displayName || "Admin").slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  try {
    await setDoc(doc(getFirebaseDb(), "bulletins", bulletinId), payload)
    const nowIso = new Date().toISOString()
    return { bulletin: normalizeBulletinDoc(bulletinId, { ...payload, createdAt: nowIso, updatedAt: nowIso }) }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path)
  }
}

export async function updateBulletin(
  id: string,
  updates: { title: string; content: string; priority?: "low" | "medium" | "high" },
): Promise<void> {
  if (isExpressMode()) {
    await expressFetch(`bulletins/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    })
    return
  }

  const path = `bulletins/${id}`
  try {
    await updateDoc(doc(getFirebaseDb(), "bulletins", id), {
      title: updates.title.trim().slice(0, 150),
      content: updates.content.trim().slice(0, 2000),
      ...(updates.priority ? { priority: updates.priority } : {}),
      updatedAt: serverTimestamp(),
    })
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path)
  }
}

export async function deleteBulletin(id: string): Promise<void> {
  if (isExpressMode()) {
    await expressFetch(`bulletins/${encodeURIComponent(id)}`, { method: "DELETE" })
    return
  }

  const path = `bulletins/${id}`
  try {
    await deleteDoc(doc(getFirebaseDb(), "bulletins", id))
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path)
  }
}

// --- Payroll ---

export async function getPayrolls(): Promise<PayrollRecord[]> {
  if (isExpressMode()) {
    const res = await expressFetch<{ payrolls: any[] }>("payroll")
    return (res.payrolls || []).map((p) => ({
      id: String(p.id),
      month: String(p.month || ""),
      department: String(p.department || "all"),
      status: p.status || "draft",
      totalAmount: Number(p.amount ?? p.totalAmount) || 0,
      employeeCount: Number(p.employeeCount) || 0,
      createdBy: String(p.userId || p.createdBy || ""),
      createdAt: toIsoString(p.createdAt),
      updatedAt: toIsoString(p.updatedAt),
    }))
  }

  if (!getFirebaseAuth().currentUser) return []
  const path = "payrolls"
  try {
    const snap = await getDocs(
      query(
        collection(getFirebaseDb(), path),
        where("status", "in", ["draft", "finalized", "processed"]),
        limit(50),
      ),
    )
    return snap.docs
      .map((d) => {
        const data = d.data()
        return {
          id: d.id,
          month: String(data.month || ""),
          department: String(data.department || "all"),
          status: data.status || "draft",
          totalAmount: Number(data.totalAmount) || 0,
          employeeCount: Number(data.employeeCount) || 0,
          createdBy: String(data.createdBy || ""),
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        }
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path)
  }
}

export async function savePayroll(payrollData: {
  month: string
  department: string
  status: "draft" | "finalized" | "processed"
  totalAmount: number
  employeeCount: number
}): Promise<PayrollRecord> {
  if (isExpressMode()) {
    const res = await expressFetch<{ payroll: any }>("payroll", {
      method: "POST",
      body: JSON.stringify({
        month: payrollData.month,
        department: payrollData.department,
        status: payrollData.status,
        amount: payrollData.totalAmount,
        employeeCount: payrollData.employeeCount,
      }),
    })
    return {
      id: String(res.payroll.id),
      month: res.payroll.month,
      department: res.payroll.department,
      status: res.payroll.status,
      totalAmount: Number(res.payroll.amount) || 0,
      employeeCount: Number(res.payroll.employeeCount) || 0,
      createdBy: String(res.payroll.userId || ""),
      createdAt: toIsoString(res.payroll.createdAt),
      updatedAt: toIsoString(res.payroll.updatedAt),
    }
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) throw new Error("You must be signed in to manage payroll.")

  const payrollId = makeSafeId("pay")
  const path = `payrolls/${payrollId}`
  const payload = {
    month: payrollData.month.slice(0, 40),
    department: payrollData.department.slice(0, 80),
    status: payrollData.status,
    totalAmount: Math.max(0, Number(payrollData.totalAmount) || 0),
    employeeCount: Math.max(0, Number(payrollData.employeeCount) || 0),
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  try {
    await setDoc(doc(getFirebaseDb(), "payrolls", payrollId), payload)
    const nowIso = new Date().toISOString()
    return { id: payrollId, ...payload, createdAt: nowIso, updatedAt: nowIso }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path)
  }
}

// --- Audit Logs (replaces localStorage.recentActivities) ---

export async function getAuditLogs(options?: { allUsers?: boolean; max?: number }): Promise<AuditLogRecord[]> {
  if (isExpressMode()) {
    const res = await expressFetch<{ logs: any[] }>("audit-logs")
    return (res.logs || []).map((l) => ({
      id: String(l.id),
      eventType: String(l.eventType || "Activity"),
      description: String(l.description || ""),
      userId: String(l.userId || ""),
      userEmail: String(l.userEmail || ""),
      userName: String(l.userName || l.userEmail || "User"),
      userRole: String(l.userRole || "employee"),
      createdAt: toIsoString(l.createdAt),
    }))
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) return []

  const path = "auditLogs"
  try {
    const maxItems = options?.max || 50
    const q = options?.allUsers
      ? query(collection(getFirebaseDb(), path), orderBy("createdAt", "desc"), limit(maxItems))
      : query(collection(getFirebaseDb(), path), where("userId", "==", uid), limit(maxItems))
    const snap = await getDocs(q)
    return snap.docs
      .map((d) => {
        const data = d.data()
        return {
          id: d.id,
          eventType: String(data.eventType || "Activity"),
          description: String(data.description || ""),
          userId: String(data.userId || ""),
          userEmail: String(data.userEmail || ""),
          userName: String(data.userName || "User"),
          userRole: String(data.userRole || "employee"),
          createdAt: toIsoString(data.createdAt),
        }
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path)
  }
}

export async function createAuditLog(entry: {
  eventType: string
  description: string
  userRole?: string
  userName?: string
  userEmail?: string
}): Promise<void> {
  if (isExpressMode()) {
    await expressFetch("audit-logs", {
      method: "POST",
      body: JSON.stringify({ eventType: entry.eventType, description: entry.description }),
    }).catch(() => {})
    return
  }

  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) return

  const logId = makeSafeId("log")
  const path = `auditLogs/${logId}`
  try {
    await setDoc(doc(getFirebaseDb(), "auditLogs", logId), {
      eventType: entry.eventType.slice(0, 80),
      description: entry.description.slice(0, 500),
      userId: uid,
      userEmail: (entry.userEmail || getFirebaseAuth().currentUser?.email || "").slice(0, 200),
      userName: (entry.userName || getFirebaseAuth().currentUser?.displayName || "User").slice(0, 120),
      userRole: (entry.userRole || "employee").slice(0, 40),
      createdAt: serverTimestamp(),
    })
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path)
  }
}

// --- Settings (replaces localStorage adminSettings/hrSettings/userSettings) ---

export async function getSettings<T extends object>(
  settingId: string,
  fallback: T,
): Promise<T> {
  if (isExpressMode() || !getFirebaseAuth().currentUser) return fallback

  const path = `settings/${settingId}`
  try {
    const snap = await getDoc(doc(getFirebaseDb(), "settings", settingId))
    if (!snap.exists()) return fallback
    const payload = snap.data()?.payload
    return payload && typeof payload === "object" ? ({ ...fallback, ...payload } as T) : fallback
  } catch {
    return fallback
  }
}

export async function saveSettings<T extends object>(
  settingId: string,
  scope: "admin" | "hr" | "user",
  payload: T,
): Promise<void> {
  if (isExpressMode()) return
  const uid = getFirebaseAuth().currentUser?.uid
  if (!uid) throw new Error("You must be signed in to save settings.")

  const path = `settings/${settingId}`
  try {
    await setDoc(doc(getFirebaseDb(), "settings", settingId), {
      scope,
      ownerId: uid,
      payload,
      updatedAt: serverTimestamp(),
    })
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path)
  }
}

// --- Record Integrity Verification ---

export async function getBlockchainStatus(): Promise<{
  mode: "on-chain" | "read-only" | "off-chain-hash"
  network: string | null
  chainId: string | null
  contractAddress: string | null
  signerAddress: string | null
  totalAnchored: string | null
  explorerBaseUrl?: string
  hint?: string | null
}> {
  if (isExpressMode()) {
    return expressFetch("blockchain/status")
  }
  const idToken = await getFirebaseAuth().currentUser?.getIdToken()
  if (!idToken) {
    return {
      mode: "off-chain-hash",
      network: null,
      chainId: null,
      contractAddress: null,
      signerAddress: null,
      totalAnchored: null,
    }
  }
  const res = await fetch("/api/blockchain/status", {
    headers: { Authorization: `Bearer ${idToken}` },
  })
  if (!res.ok) {
    return {
      mode: "off-chain-hash",
      network: null,
      chainId: null,
      contractAddress: null,
      signerAddress: null,
      totalAnchored: null,
    }
  }
  return res.json()
}

export async function verifyAttendanceRecord(recordId: string): Promise<{
  verified: boolean
  hash: string | null
  txHash?: string | null
  anchoredOnChain?: boolean
  anchoredAt?: string | null
  explorerUrl?: string | null
  timestamp: string
}> {
  if (isExpressMode()) {
    return expressFetch("blockchain/verify", {
      method: "POST",
      body: JSON.stringify({ recordId }),
    })
  }

  const path = `attendance/${recordId}`
  try {
    const snap = await getDoc(doc(getFirebaseDb(), "attendance", recordId))
    if (!snap.exists()) {
      return {
        verified: false,
        hash: null,
        txHash: null,
        anchoredOnChain: false,
        anchoredAt: null,
        explorerUrl: null,
        timestamp: new Date().toISOString(),
      }
    }
    const data = snap.data()
    const canonicalHash = await computeRecordHash({
      userId: data.userId,
      date: data.date,
      checkIn: data.checkIn,
      dutyMode: data.dutyMode || "office",
      location: data.location || null,
      latitude: typeof data.latitude === "number" ? data.latitude : null,
      longitude: typeof data.longitude === "number" ? data.longitude : null,
    })
    const firstTimelineEntry =
      Array.isArray(data.dutyTimeline) && data.dutyTimeline.length > 0 ? data.dutyTimeline[0] : null
    const initialTimelineHash = firstTimelineEntry
      ? await computeRecordHash({
          userId: data.userId,
          date: data.date,
          checkIn: data.checkIn,
          dutyMode: firstTimelineEntry.mode || "office",
          location: firstTimelineEntry.location || data.location || null,
          latitude: typeof firstTimelineEntry.latitude === "number" ? firstTimelineEntry.latitude : (typeof data.latitude === "number" ? data.latitude : null),
          longitude: typeof firstTimelineEntry.longitude === "number" ? firstTimelineEntry.longitude : (typeof data.longitude === "number" ? data.longitude : null),
        })
      : null
    const legacyHashIn = await computeRecordHash({
      userId: data.userId,
      date: data.date,
      checkIn: data.checkIn,
      status: "in",
      location: data.location || null,
    })
    const legacyHashStatus = await computeRecordHash({
      userId: data.userId,
      date: data.date,
      checkIn: data.checkIn,
      status: data.status,
      location: data.location || null,
    })
    const hashMatches = Boolean(
      data.blockchainHash &&
        (data.blockchainHash === canonicalHash ||
          (initialTimelineHash && data.blockchainHash === initialTimelineHash) ||
          data.blockchainHash === legacyHashIn ||
          data.blockchainHash === legacyHashStatus),
    )

    let anchoredOnChain = false
    let anchoredAt: string | null = null
    let checkedOnChain = false
    let explorerUrl: string | null = null

    try {
      const idToken = await getFirebaseAuth().currentUser?.getIdToken()
      if (idToken && data.blockchainHash) {
        const res = await fetch("/api/blockchain/verify", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ recordHash: data.blockchainHash, txHash: data.txHash || null }),
        })
        if (res.ok) {
          const onChain = await res.json()
          checkedOnChain = Boolean(onChain.checkedOnChain)
          anchoredOnChain = Boolean(onChain.anchoredOnChain)
          anchoredAt = onChain.anchoredAt || null
          explorerUrl = onChain.explorerUrl || null
        }
      }
    } catch {
      // Fall back to SHA-256 verification if RPC check is unavailable
    }

    return {
      verified: checkedOnChain && data.txHash ? hashMatches && anchoredOnChain : hashMatches,
      hash: data.blockchainHash || null,
      txHash: data.txHash || null,
      anchoredOnChain,
      anchoredAt,
      explorerUrl,
      timestamp: toIsoString(data.createdAt),
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path)
  }
}
