import express, { type Request, type Response, type NextFunction } from "express";
import { PrismaClient } from "@prisma/client";
import crypto from "crypto";
import dotenv from "dotenv";
import cors from "cors";
import {
  anchorAttendanceHash,
  verifyAttendanceHashOnChain,
  getBlockchainStatus,
} from "./blockchain";

dotenv.config();

const prisma = new PrismaClient();
const app = express();

const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "http://localhost:3000";

app.use(express.json({ limit: "1mb" }));
app.use(
  cors({
    origin: ALLOWED_ORIGIN,
    credentials: true,
  }),
);

// --- Security helpers ---

interface TokenPayload {
  userId: number;
  email: string;
  role: string;
  name: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  auth?: TokenPayload;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signToken(payload: Omit<TokenPayload, "exp">, ttlMs = 8 * 60 * 60 * 1000): string {
  const fullPayload: TokenPayload = { ...payload, exp: Date.now() + ttlMs };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TokenPayload;
    if (!parsed.userId || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function safeUser<T extends { password?: string }>(user: T): Omit<T, "password"> {
  const { password: _removed, ...rest } = user;
  return rest;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const payload = verifyToken(header.slice(7));
  if (!payload) {
    res.status(401).json({ error: "Invalid or expired session" });
    return;
  }
  req.auth = payload;
  next();
}

function requireRoles(...roles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    next();
  };
}

function computeIntegrityHash(payload: Record<string, unknown>): string {
  return (
    "0x" +
    crypto
      .createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex")
  );
}

// --- Health ---

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "blockchain-attendance-backend" });
});

// --- Auth ---

app.post("/api/auth/register", async (req, res) => {
  try {
    const { email, password, name, department, jobTitle, ethereumAddress } = req.body ?? {};
    if (!email || !password || !name || String(password).length < 6) {
      res.status(400).json({ error: "Valid name, email, and password (6+ chars) are required" });
      return;
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      res.status(409).json({ error: "A user with this email already exists" });
      return;
    }

    // Self-registration is always scoped to the standard employee role
    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        password: hashPassword(String(password)),
        name: String(name).trim().slice(0, 120),
        role: "employee",
        department: String(department || "General").trim().slice(0, 80),
        jobTitle: String(jobTitle || "Staff").trim().slice(0, 80),
        status: "Active",
        ethereumAddress: ethereumAddress ? String(ethereumAddress).trim() : null,
      },
    });

    await prisma.auditLog.create({
      data: {
        eventType: "auth:register",
        description: `${user.name} registered an account`,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
      },
    });

    const token = signToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    });

    res.status(201).json({ user: safeUser(user), token });
  } catch (error) {
    console.error("Registration error:", error);
    res.status(500).json({ error: "Failed to register user" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    if (!email || !password) {
      res.status(400).json({ error: "Email and password are required" });
      return;
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

    if (!user || !verifyPassword(String(password), user.password)) {
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }

    const token = signToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    });

    await prisma.auditLog.create({
      data: {
        eventType: "auth:login",
        description: `${user.name} signed in`,
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
      },
    });

    res.json({ user: safeUser(user), token });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ error: "Authentication failed" });
  }
});

app.get("/api/auth/me", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res.json({ user: safeUser(user) });
  } catch (error) {
    console.error("Profile fetch error:", error);
    res.status(500).json({ error: "Failed to load current user" });
  }
});

// --- Users (Single Source of Truth) ---

app.get("/api/users", requireAuth, requireRoles("admin", "hr", "supervisor"), async (_req, res) => {
  try {
    const users = await prisma.user.findMany({ orderBy: { createdAt: "desc" } });
    res.json({ users: users.map(safeUser) });
  } catch (error) {
    console.error("Error fetching users:", error);
    res.status(500).json({ error: "Failed to fetch users" });
  }
});

app.post("/api/users", requireAuth, requireRoles("admin", "hr"), async (req: AuthenticatedRequest, res) => {
  try {
    const { email, password, name, role, department, jobTitle, status, ethereumAddress } = req.body ?? {};
    if (!email || !name) {
      res.status(400).json({ error: "Name and email are required" });
      return;
    }

    const allowedRoles = ["employee", "supervisor", "hr", "admin"];
    const normalizedRole = allowedRoles.includes(String(role)) ? String(role) : "employee";
    const normalizedEmail = String(email).trim().toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      res.status(409).json({ error: "A user with this email already exists" });
      return;
    }

    const tempPassword = password && String(password).length >= 6
      ? String(password)
      : crypto.randomBytes(12).toString("base64url");

    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        password: hashPassword(tempPassword),
        name: String(name).trim().slice(0, 120),
        role: normalizedRole,
        department: String(department || "General").trim().slice(0, 80),
        jobTitle: String(jobTitle || "Staff").trim().slice(0, 80),
        status: status === "Inactive" ? "Inactive" : "Active",
        ethereumAddress: ethereumAddress ? String(ethereumAddress).trim() : null,
      },
    });

    await prisma.auditLog.create({
      data: {
        eventType: "user:create",
        description: `${req.auth!.name} added user ${user.name} (${user.role})`,
        userId: req.auth!.userId,
        userEmail: req.auth!.email,
        userRole: req.auth!.role,
      },
    });

    res.status(201).json({ user: safeUser(user) });
  } catch (error) {
    console.error("Error creating user:", error);
    res.status(500).json({ error: "Failed to create user" });
  }
});

app.put("/api/users/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }

    const isPrivileged = ["admin", "hr"].includes(req.auth!.role);
    if (!isPrivileged && req.auth!.userId !== targetId) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const { name, department, jobTitle, phoneNumber, address, emergencyContact, role, status } = req.body ?? {};
    const updateData: Record<string, unknown> = {};
    if (typeof name === "string" && name.trim()) updateData.name = name.trim().slice(0, 120);
    if (typeof department === "string") updateData.department = department.trim().slice(0, 80);
    if (typeof jobTitle === "string") updateData.jobTitle = jobTitle.trim().slice(0, 80);
    if (typeof phoneNumber === "string") updateData.phoneNumber = phoneNumber.trim().slice(0, 40);
    if (typeof address === "string") updateData.address = address.trim().slice(0, 200);
    if (typeof emergencyContact === "string") updateData.emergencyContact = emergencyContact.trim().slice(0, 120);

    if (isPrivileged) {
      const allowedRoles = ["employee", "supervisor", "hr", "admin"];
      if (typeof role === "string" && allowedRoles.includes(role)) updateData.role = role;
      if (status === "Active" || status === "Inactive") updateData.status = status;
    }

    const user = await prisma.user.update({
      where: { id: targetId },
      data: updateData,
    });

    res.json({ user: safeUser(user) });
  } catch (error) {
    console.error("Error updating user:", error);
    res.status(500).json({ error: "Failed to update user" });
  }
});

app.delete("/api/users/:id", requireAuth, requireRoles("admin", "hr"), async (req: AuthenticatedRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }

    const deleted = await prisma.user.delete({ where: { id: targetId } });
    await prisma.auditLog.create({
      data: {
        eventType: "user:delete",
        description: `${req.auth!.name} deleted user ${deleted.name}`,
        userId: req.auth!.userId,
        userEmail: req.auth!.email,
        userRole: req.auth!.role,
      },
    });
    res.json({ success: true });
  } catch (error) {
    console.error("Error deleting user:", error);
    res.status(500).json({ error: "Failed to delete user" });
  }
});

// --- Attendance ---

app.get("/api/attendance", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const queryUserId = req.query.userId ? Number(req.query.userId) : undefined;
    const date = typeof req.query.date === "string" ? req.query.date : undefined;

    const isPrivileged = ["admin", "hr", "supervisor"].includes(req.auth!.role);
    const effectiveUserId = isPrivileged ? queryUserId : req.auth!.userId;

    const records = await prisma.attendance.findMany({
      where: {
        ...(effectiveUserId && Number.isInteger(effectiveUserId) ? { userId: effectiveUserId } : {}),
        ...(date ? { date } : {}),
      },
      include: {
        user: { select: { id: true, name: true, email: true, department: true } },
      },
      orderBy: { checkIn: "desc" },
      take: 200,
    });

    res.json({ records });
  } catch (error) {
    console.error("Error fetching attendance:", error);
    res.status(500).json({ error: "Failed to fetch attendance records" });
  }
});

app.post("/api/attendance", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const {
      date,
      checkIn,
      checkOut,
      status,
      dutyMode,
      location,
      latitude,
      longitude,
      faultNote,
      approvalStatus,
      totalBreakTime,
      overtime,
    } = req.body ?? {};
    const targetUserId = req.auth!.userId;
    const checkInDate = checkIn ? new Date(checkIn) : new Date();
    if (Number.isNaN(checkInDate.getTime())) {
      res.status(400).json({ error: "Invalid check-in timestamp" });
      return;
    }

    const allowedStatuses = ["in", "field_work", "emergency", "break", "overtime", "out", "present", "absent", "late", "leave"];
    const normalizedStatus = allowedStatuses.includes(String(status)) ? String(status) : "in";
    const allowedDutyModes = ["office", "field_work", "emergency_callout"];
    const normalizedDutyMode = allowedDutyModes.includes(String(dutyMode))
      ? String(dutyMode)
      : normalizedStatus === "field_work"
        ? "field_work"
        : normalizedStatus === "emergency"
          ? "emergency_callout"
          : "office";
    const parsedLatRaw = typeof latitude === "string" && latitude.trim() !== "" ? Number(latitude) : latitude;
    const parsedLngRaw = typeof longitude === "string" && longitude.trim() !== "" ? Number(longitude) : longitude;
    const hasValidInPair =
      typeof parsedLatRaw === "number" &&
      Number.isFinite(parsedLatRaw) &&
      parsedLatRaw >= -90 &&
      parsedLatRaw <= 90 &&
      typeof parsedLngRaw === "number" &&
      Number.isFinite(parsedLngRaw) &&
      parsedLngRaw >= -180 &&
      parsedLngRaw <= 180;
    const parsedLat = hasValidInPair ? Math.round(parsedLatRaw * 1_000_000) / 1_000_000 : null;
    const parsedLng = hasValidInPair ? Math.round(parsedLngRaw * 1_000_000) / 1_000_000 : null;
    // Keep field_work and emergency_callout Active during the shift; transition to Pending Approval on Field Clock-Out
    const normalizedApproval = "not_required";

    const normalizedDate =
      typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? date
        : checkInDate.toISOString().split("T")[0];

    const recordPayload = {
      userId: targetUserId,
      date: normalizedDate,
      checkIn: checkInDate.toISOString(),
      dutyMode: normalizedDutyMode,
      location: location ? String(location).slice(0, 120) : null,
      latitude: parsedLat,
      longitude: parsedLng,
    };

    const blockchainHash = computeIntegrityHash(recordPayload);
    const anchorResult = await anchorAttendanceHash(blockchainHash);

    const record = await prisma.attendance.create({
      data: {
        userId: targetUserId,
        date: normalizedDate,
        checkIn: checkInDate,
        checkOut: checkOut ? new Date(checkOut) : null,
        status: normalizedStatus,
        dutyMode: normalizedDutyMode,
        totalBreakTime: Number.isFinite(Number(totalBreakTime)) ? Number(totalBreakTime) : 0,
        overtime: Number.isFinite(Number(overtime)) ? Number(overtime) : 0,
        location: location ? String(location).slice(0, 120) : null,
        latitude: parsedLat,
        longitude: parsedLng,
        faultNote: faultNote ? String(faultNote).slice(0, 300) : null,
        approvalStatus: normalizedApproval,
        blockchainHash,
        txHash: anchorResult.txHash,
        verified: true,
      },
      include: {
        user: { select: { id: true, name: true, email: true, department: true } },
      },
    });

    res.status(201).json({ record, blockchain: anchorResult });
  } catch (error) {
    console.error("Error recording attendance:", error);
    res.status(500).json({ error: "Failed to record attendance" });
  }
});

app.put("/api/attendance/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const recordId = Number(req.params.id);
    if (!Number.isInteger(recordId)) {
      res.status(400).json({ error: "Invalid attendance record ID" });
      return;
    }

    const existing = await prisma.attendance.findUnique({ where: { id: recordId } });
    if (!existing) {
      res.status(404).json({ error: "Attendance record not found" });
      return;
    }

    const isPrivileged = ["admin", "hr", "supervisor"].includes(req.auth!.role);
    if (!isPrivileged && existing.userId !== req.auth!.userId) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const {
      checkOut,
      status,
      totalBreakTime,
      overtime,
      breakStartTime,
      overtimeStartTime,
      location,
      latitude,
      longitude,
      checkOutLocation,
      checkOutLatitude,
      checkOutLongitude,
      clockOutMethod,
      faultNote,
      approvalStatus,
      approvalComment,
    } = req.body ?? {};

    const allowedStatuses = ["in", "field_work", "emergency", "break", "overtime", "out", "present", "absent", "late", "leave"];
    const rawOutLat =
      typeof checkOutLatitude === "string" && checkOutLatitude.trim() !== ""
        ? Number(checkOutLatitude)
        : checkOutLatitude;
    const rawOutLng =
      typeof checkOutLongitude === "string" && checkOutLongitude.trim() !== ""
        ? Number(checkOutLongitude)
        : checkOutLongitude;
    const hasValidOutPair =
      typeof rawOutLat === "number" &&
      Number.isFinite(rawOutLat) &&
      rawOutLat >= -90 &&
      rawOutLat <= 90 &&
      typeof rawOutLng === "number" &&
      Number.isFinite(rawOutLng) &&
      rawOutLng >= -180 &&
      rawOutLng <= 180;
    const parsedOutLat = hasValidOutPair ? Math.round(rawOutLat * 1_000_000) / 1_000_000 : null;
    const parsedOutLng = hasValidOutPair ? Math.round(rawOutLng * 1_000_000) / 1_000_000 : null;

    let validatedCheckOutDate: Date | null | undefined;
    if (checkOut !== undefined) {
      if (checkOut === null || checkOut === "") {
        validatedCheckOutDate = null;
      } else {
        const candidate = new Date(checkOut);
        if (Number.isNaN(candidate.getTime())) {
          res.status(400).json({ error: "Invalid check-out timestamp" });
          return;
        }
        validatedCheckOutDate = candidate;
      }
    }

    let checkOutHash: string | undefined;
    let checkOutTxHash: string | null | undefined;
    if (validatedCheckOutDate) {
      checkOutHash = computeIntegrityHash({
        recordId,
        userId: existing.userId,
        checkOut: validatedCheckOutDate.toISOString(),
        clockOutMethod: clockOutMethod === "field" ? "field" : "office",
        checkOutLocation: checkOutLocation ? String(checkOutLocation).trim().slice(0, 120) : null,
        checkOutLatitude: parsedOutLat,
        checkOutLongitude: parsedOutLng,
      });
      const anchorResult = await anchorAttendanceHash(checkOutHash);
      checkOutTxHash = anchorResult.txHash;
    }

    const updateData: Record<string, unknown> = {
      ...(validatedCheckOutDate !== undefined ? { checkOut: validatedCheckOutDate } : {}),
      ...(typeof status === "string" && allowedStatuses.includes(status) ? { status } : {}),
      ...(totalBreakTime !== undefined ? { totalBreakTime: Math.max(0, Math.round(Number(totalBreakTime) || 0)) } : {}),
      ...(overtime !== undefined ? { overtime: Math.max(0, Math.round(Number(overtime) || 0)) } : {}),
      ...(breakStartTime !== undefined
        ? { breakStartTime: breakStartTime && !Number.isNaN(new Date(breakStartTime).getTime()) ? new Date(breakStartTime) : null }
        : {}),
      ...(overtimeStartTime !== undefined
        ? { overtimeStartTime: overtimeStartTime && !Number.isNaN(new Date(overtimeStartTime).getTime()) ? new Date(overtimeStartTime) : null }
        : {}),
      ...(location !== undefined ? { location: location ? String(location).trim().slice(0, 120) : null } : {}),
      ...(typeof latitude === "number" && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 ? { latitude } : {}),
      ...(typeof longitude === "number" && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180 ? { longitude } : {}),
      ...(checkOutLocation !== undefined
        ? { checkOutLocation: checkOutLocation ? String(checkOutLocation).trim().slice(0, 120) : null }
        : {}),
      ...(checkOutLatitude !== undefined || checkOutLongitude !== undefined
        ? { checkOutLatitude: parsedOutLat, checkOutLongitude: parsedOutLng }
        : {}),
      ...(clockOutMethod === "field" || clockOutMethod === "office" ? { clockOutMethod } : {}),
      ...(faultNote !== undefined ? { faultNote: faultNote ? String(faultNote).trim().slice(0, 300) : null } : {}),
      ...(checkOutHash ? { checkOutHash, checkOutTxHash } : {}),
    };

    if (validatedCheckOutDate && (clockOutMethod === "field" || approvalStatus === "pending")) {
      updateData.approvalStatus = "pending";
    }

    if (isPrivileged && (approvalStatus === "approved" || approvalStatus === "rejected")) {
      updateData.approvalStatus = approvalStatus;
      updateData.approvedBy = req.auth!.name;
      if (typeof approvalComment === "string") {
        updateData.approvalComment = approvalComment.slice(0, 300);
      }
    }

    const record = await prisma.attendance.update({
      where: { id: recordId },
      data: updateData,
    });

    res.json({ record });
  } catch (error) {
    console.error("Error updating attendance:", error);
    res.status(500).json({ error: "Failed to update attendance record" });
  }
});

// --- Leave Requests ---

app.get("/api/leave", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const isPrivileged = ["admin", "hr", "supervisor"].includes(req.auth!.role);
    const statusFilter = typeof req.query.status === "string" ? req.query.status : undefined;

    const applications = await prisma.leaveRequest.findMany({
      where: {
        ...(!isPrivileged ? { userId: req.auth!.userId } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      include: {
        user: { select: { id: true, name: true, email: true, department: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    res.json({ applications });
  } catch (error) {
    console.error("Error fetching leave requests:", error);
    res.status(500).json({ error: "Failed to fetch leave requests" });
  }
});

app.post("/api/leave", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { startDate, endDate, leaveType, reason } = req.body ?? {};
    if (!startDate || !endDate || !leaveType || !reason) {
      res.status(400).json({ error: "Start date, end date, leave type, and reason are required" });
      return;
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      res.status(400).json({ error: "Invalid leave date range" });
      return;
    }

    const days = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    const application = await prisma.leaveRequest.create({
      data: {
        userId: req.auth!.userId,
        startDate: start,
        endDate: end,
        days,
        leaveType: String(leaveType).slice(0, 60),
        reason: String(reason).slice(0, 500),
        status: "pending",
      },
    });

    res.status(201).json({ application });
  } catch (error) {
    console.error("Error creating leave request:", error);
    res.status(500).json({ error: "Failed to submit leave request" });
  }
});

app.put("/api/leave/:id", requireAuth, requireRoles("admin", "hr", "supervisor"), async (req: AuthenticatedRequest, res) => {
  try {
    const leaveId = Number(req.params.id);
    const { status, reviewComment } = req.body ?? {};
    if (!Number.isInteger(leaveId) || !["approved", "rejected"].includes(String(status))) {
      res.status(400).json({ error: "Valid leave ID and status (approved/rejected) are required" });
      return;
    }

    const application = await prisma.leaveRequest.update({
      where: { id: leaveId },
      data: {
        status: String(status),
        reviewComment: reviewComment ? String(reviewComment).slice(0, 500) : null,
        reviewedById: req.auth!.userId,
      },
    });

    res.json({ application });
  } catch (error) {
    console.error("Error updating leave request:", error);
    res.status(500).json({ error: "Failed to update leave request" });
  }
});

// --- Bulletins ---

app.get("/api/bulletins", requireAuth, async (_req, res) => {
  try {
    const bulletins = await prisma.bulletin.findMany({
      include: { author: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json({ bulletins });
  } catch (error) {
    console.error("Error fetching bulletins:", error);
    res.status(500).json({ error: "Failed to fetch bulletins" });
  }
});

app.post("/api/bulletins", requireAuth, requireRoles("admin", "hr", "supervisor"), async (req: AuthenticatedRequest, res) => {
  try {
    const { title, content, priority } = req.body ?? {};
    if (!title || !content) {
      res.status(400).json({ error: "Title and content are required" });
      return;
    }

    const bulletin = await prisma.bulletin.create({
      data: {
        title: String(title).trim().slice(0, 150),
        content: String(content).trim().slice(0, 2000),
        priority: ["low", "medium", "high"].includes(String(priority)) ? String(priority) : "medium",
        authorId: req.auth!.userId,
      },
    });

    res.status(201).json({ bulletin });
  } catch (error) {
    console.error("Error creating bulletin:", error);
    res.status(500).json({ error: "Failed to create bulletin" });
  }
});

app.delete("/api/bulletins/:id", requireAuth, requireRoles("admin", "hr"), async (req, res) => {
  try {
    const bulletinId = Number(req.params.id);
    if (!Number.isInteger(bulletinId)) {
      res.status(400).json({ error: "Invalid bulletin ID" });
      return;
    }

    await prisma.bulletin.delete({ where: { id: bulletinId } });
    res.json({ success: true });
  } catch (error) {
    console.error("Error deleting bulletin:", error);
    res.status(500).json({ error: "Failed to delete bulletin" });
  }
});

// --- Issues ---

app.get("/api/issues", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const isPrivileged = ["admin", "hr", "supervisor"].includes(req.auth!.role);
    const issues = await prisma.issue.findMany({
      where: isPrivileged ? {} : { reporterId: req.auth!.userId },
      include: {
        reporter: { select: { id: true, name: true, email: true, department: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json({ issues });
  } catch (error) {
    console.error("Error fetching issues:", error);
    res.status(500).json({ error: "Failed to fetch issues" });
  }
});

app.post("/api/issues", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { title, issueType, description, priority } = req.body ?? {};
    if (!description || (!title && !issueType)) {
      res.status(400).json({ error: "Issue type/title and description are required" });
      return;
    }

    const issue = await prisma.issue.create({
      data: {
        title: String(title || issueType).trim().slice(0, 150),
        issueType: String(issueType || title).trim().slice(0, 80),
        description: String(description).trim().slice(0, 2000),
        priority: ["low", "medium", "high"].includes(String(priority)) ? String(priority) : "medium",
        status: "pending",
        reporterId: req.auth!.userId,
      },
    });

    res.status(201).json({ issue });
  } catch (error) {
    console.error("Error creating issue:", error);
    res.status(500).json({ error: "Failed to create issue" });
  }
});

app.put("/api/issues/:id", requireAuth, requireRoles("admin", "hr", "supervisor"), async (req, res) => {
  try {
    const issueId = Number(req.params.id);
    if (!Number.isInteger(issueId)) {
      res.status(400).json({ error: "Invalid issue ID" });
      return;
    }

    const { status, notes, priority } = req.body ?? {};
    const issue = await prisma.issue.update({
      where: { id: issueId },
      data: {
        ...(typeof status === "string" ? { status } : {}),
        ...(typeof notes === "string" ? { notes: notes.slice(0, 1000) } : {}),
        ...(typeof priority === "string" ? { priority } : {}),
      },
    });

    res.json({ issue });
  } catch (error) {
    console.error("Error updating issue:", error);
    res.status(500).json({ error: "Failed to update issue" });
  }
});

// --- Payroll ---

app.get("/api/payroll", requireAuth, requireRoles("admin", "hr"), async (_req, res) => {
  try {
    const payrolls = await prisma.payroll.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json({ payrolls });
  } catch (error) {
    console.error("Error fetching payroll:", error);
    res.status(500).json({ error: "Failed to fetch payroll records" });
  }
});

app.post("/api/payroll", requireAuth, requireRoles("admin", "hr"), async (req: AuthenticatedRequest, res) => {
  try {
    const { month, department, amount, basicSalary, overtimeAmount, deductions, employeeCount, status } = req.body ?? {};
    if (!month || typeof Number(amount) !== "number" || Number.isNaN(Number(amount))) {
      res.status(400).json({ error: "Valid month and amount are required" });
      return;
    }

    const payroll = await prisma.payroll.create({
      data: {
        month: String(month).slice(0, 40),
        department: String(department || "all").slice(0, 80),
        amount: Number(amount),
        basicSalary: Number(basicSalary) || 0,
        overtimeAmount: Number(overtimeAmount) || 0,
        deductions: Number(deductions) || 0,
        employeeCount: Number(employeeCount) || 1,
        status: ["draft", "finalized", "processed"].includes(String(status)) ? String(status) : "draft",
        processed: status === "processed",
        userId: req.auth!.userId,
      },
    });

    res.status(201).json({ payroll });
  } catch (error) {
    console.error("Error saving payroll:", error);
    res.status(500).json({ error: "Failed to save payroll record" });
  }
});

// --- Audit Logs ---

app.get("/api/audit-logs", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const isPrivileged = ["admin", "hr", "supervisor"].includes(req.auth!.role);
    const logs = await prisma.auditLog.findMany({
      where: isPrivileged ? {} : { userId: req.auth!.userId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json({ logs });
  } catch (error) {
    console.error("Error fetching audit logs:", error);
    res.status(500).json({ error: "Failed to fetch audit logs" });
  }
});

app.post("/api/audit-logs", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { eventType, description, details } = req.body ?? {};
    if (!eventType || !description) {
      res.status(400).json({ error: "eventType and description are required" });
      return;
    }

    const log = await prisma.auditLog.create({
      data: {
        eventType: String(eventType).slice(0, 80),
        description: String(description).slice(0, 500),
        userId: req.auth!.userId,
        userEmail: req.auth!.email,
        userRole: req.auth!.role,
        details: details && typeof details === "object" ? details : undefined,
      },
    });
    res.status(201).json({ log });
  } catch (error) {
    console.error("Error creating audit log:", error);
    res.status(500).json({ error: "Failed to record audit log" });
  }
});

// --- Record Integrity & On-Chain Verification ---

app.get("/api/blockchain/status", requireAuth, async (_req, res) => {
  try {
    const status = await getBlockchainStatus();
    res.json(status);
  } catch (error) {
    console.error("Blockchain status error:", error);
    res.status(500).json({ error: "Failed to read blockchain status" });
  }
});

app.post("/api/blockchain/verify", requireAuth, async (req, res) => {
  try {
    const { recordId } = req.body ?? {};
    const id = Number(recordId);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Valid attendance record ID is required" });
      return;
    }

    const attendance = await prisma.attendance.findUnique({ where: { id } });
    if (!attendance) {
      res.status(404).json({ error: "Attendance record not found" });
      return;
    }

    const expectedHash = computeIntegrityHash({
      userId: attendance.userId,
      date: attendance.date,
      checkIn: attendance.checkIn.toISOString(),
      status: attendance.status,
      location: attendance.location ?? null,
    });

    const hashMatches = Boolean(attendance.blockchainHash && attendance.blockchainHash === expectedHash);
    const onChain = await verifyAttendanceHashOnChain(expectedHash, attendance.txHash ?? null);
    const verified = onChain.checkedOnChain ? hashMatches && onChain.anchoredOnChain : hashMatches;

    res.json({
      verified,
      hashMatches,
      hash: attendance.blockchainHash,
      txHash: attendance.txHash,
      onChain,
      timestamp: attendance.createdAt.toISOString(),
    });
  } catch (error) {
    console.error("Verification error:", error);
    res.status(500).json({ error: "Failed to verify attendance record" });
  }
});

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => {
  console.log(`Express API server running on port ${PORT}`);
});
