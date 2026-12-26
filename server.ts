import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  AttendanceRecord,
  ChatMessage,
  ClassRecord,
  Complaint,
  FeeRecord,
  JoinRequest,
  LiveParticipant,
  LivePoll,
  LiveRoomState,
  MarkRecord,
  Role,
  User,
  WhiteboardStroke,
} from './src/types.ts';

interface StoredUser extends User {
  passwordSalt?: string;
  passwordHash?: string;
}

interface StoreData {
  users: StoredUser[];
  classes: ClassRecord[];
  joinRequests: JoinRequest[];
  attendance: AttendanceRecord[];
  marks: MarkRecord[];
  fees: FeeRecord[];
  complaints: Complaint[];
}

interface AuthenticatedRequest extends Request {
  user?: User;
}

interface PendingOtp {
  contact: string;
  contactType: 'email' | 'phone';
  hash: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

interface WsClient {
  ws: WebSocket;
  user: User | null;
  roomId: string | null;
  sessionId: string | null;
  inWaitingRoom: boolean;
}

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const OTP_TTL_MS = 1000 * 60 * 10; // 10 minutes
const OTP_COOLDOWN_MS = 3000;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');
if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}

function emptyStore(): StoreData {
  return {
    users: [],
    classes: [],
    joinRequests: [],
    attendance: [],
    marks: [],
    fees: [],
    complaints: [],
  };
}

function loadStore(): StoreData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_PATH)) {
      const initial = emptyStore();
      fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      classes: Array.isArray(parsed.classes) ? parsed.classes : [],
      joinRequests: Array.isArray(parsed.joinRequests) ? parsed.joinRequests : [],
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      marks: Array.isArray(parsed.marks) ? parsed.marks : [],
      fees: Array.isArray(parsed.fees) ? parsed.fees : [],
      complaints: Array.isArray(parsed.complaints) ? parsed.complaints : [],
    };
  } catch (err) {
    console.error('Failed to load store:', err);
    return emptyStore();
  }
}

const store: StoreData = loadStore();

let saveQueued = false;
function persistStore(): void {
  if (saveQueued) return;
  saveQueued = true;
  queueMicrotask(() => {
    saveQueued = false;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmpPath = path.resolve(DATA_DIR, 'store.json.tmp');
      if (!tmpPath.startsWith(DATA_DIR + path.sep)) return;
      fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmpPath, STORE_PATH);
    } catch (err) {
      console.error('Failed to persist store:', err);
    }
  });
}

// Ephemeral OTP store & active live rooms (server-authoritative)
const pendingOtps = new Map<string, PendingOtp>();
const liveRooms = new Map<string, LiveRoomState>();
const wsClients = new Set<WsClient>();

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function normalizeContact(input: string): { contact: string; type: 'email' | 'phone' } | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.includes('@')) {
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRe.test(trimmed) || trimmed.length > 120) return null;
    return { contact: trimmed, type: 'email' };
  }
  const digits = trimmed.replace(/[^\d+]/g, '');
  const numericOnly = digits.replace(/\D/g, '');
  if (numericOnly.length < 10 || numericOnly.length > 15) return null;
  return { contact: digits.startsWith('+') ? digits : `+${numericOnly}`, type: 'phone' };
}

function hashOtp(contact: string, code: string): string {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${contact}:${code}`)
    .digest('hex');
}

function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password: string, salt?: string, hash?: string): boolean {
  if (!salt || !hash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(hash, 'hex');
    return derived.length === stored.length && crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function generateClassCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

function generateUniqueClassCode(): string {
  let code = generateClassCode();
  let tries = 0;
  while (store.classes.some((c) => c.code === code) && tries < 20) {
    code = generateClassCode();
    tries++;
  }
  return code;
}

function generateParentLinkCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'P';
  for (let i = 0; i < 5; i++) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

function signSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + SESSION_TTL_MS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string | undefined | null): User | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    if (!decoded.uid || !decoded.exp || Date.now() > decoded.exp) return null;
    const user = store.users.find((u) => u.id === decoded.uid);
    if (!user || !user.active) return null;
    return user;
  } catch {
    return null;
  }
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const user = verifySessionToken(token);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.user = user;
  next();
}

function requireRole(...roles: Role[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Access denied for your role.' });
      return;
    }
    next();
  };
}

function sanitizeUser(u: StoredUser): User {
  const { passwordHash, passwordSalt: _salt, ...publicUser } = u;
  return { ...publicUser, hasPassword: Boolean(passwordHash) };
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(classId: string, payload: Record<string, unknown>, includeWaiting = false): void {
  for (const client of wsClients) {
    if (client.roomId === classId && client.user) {
      if (!client.inWaitingRoom || includeWaiting) {
        sendJson(client.ws, payload);
      }
    }
  }
}

function broadcastRoomState(classId: string): void {
  const room = liveRooms.get(classId);
  if (!room) return;
  broadcastRoom(
    classId,
    {
      type: 'room:state',
      room,
    },
    true
  );
}

function sendToUserInRoom(classId: string, userId: string, payload: Record<string, unknown>): void {
  for (const client of wsClients) {
    if (client.roomId === classId && client.user?.id === userId) {
      sendJson(client.ws, payload);
    }
  }
}

function evaluateRecordingConsent(room: LiveRoomState): void {
  if (!room.recording.requested) {
    room.recording.active = false;
    return;
  }
  const required = room.participants.filter((p) => p.role !== 'teacher');
  if (required.length === 0) {
    // Allow teacher-only solo check only if teacher consented
    room.recording.active = Boolean(room.recording.consents[room.teacherId]);
    return;
  }
  const allAgreed =
    Boolean(room.recording.consents[room.teacherId]) &&
    required.every((p) => room.recording.consents[p.userId] === true);
  room.recording.active = allAgreed;
}

function closeAttendanceEntry(classId: string, sessionId: string, studentId: string): void {
  const now = new Date();
  const entry = [...store.attendance]
    .reverse()
    .find(
      (a) =>
        a.classId === classId &&
        a.sessionId === sessionId &&
        a.studentId === studentId &&
        a.leftAt === null
    );
  if (entry) {
    entry.leftAt = now.toISOString();
    const diffMs = Math.max(0, now.getTime() - new Date(entry.joinedAt).getTime());
    entry.durationMinutes = Math.max(1, Math.round(diffMs / 60000));
    persistStore();
  }
}

function recordAttendanceJoin(cls: ClassRecord, sessionId: string, user: User, startedAtIso: string): void {
  const existingOpen = store.attendance.find(
    (a) => a.classId === cls.id && a.sessionId === sessionId && a.studentId === user.id && a.leftAt === null
  );
  if (existingOpen) return;

  const now = new Date();
  const lateThresholdMs = 10 * 60 * 1000;
  const isLate = now.getTime() - new Date(startedAtIso).getTime() > lateThresholdMs;

  store.attendance.push({
    id: generateId('att'),
    classId: cls.id,
    classTitle: cls.title,
    sessionId,
    studentId: user.id,
    studentName: user.name,
    joinedAt: now.toISOString(),
    leftAt: null,
    durationMinutes: 0,
    status: isLate ? 'late' : 'present',
  });
  persistStore();
}

function endLiveRoom(classId: string): void {
  const room = liveRooms.get(classId);
  const cls = store.classes.find((c) => c.id === classId);
  if (room) {
    for (const p of room.participants) {
      if (p.role === 'student') {
        closeAttendanceEntry(classId, room.sessionId, p.userId);
      }
    }
    broadcastRoom(classId, { type: 'room:ended', classId }, true);
    for (const client of wsClients) {
      if (client.roomId === classId) {
        client.roomId = null;
        client.sessionId = null;
        client.inWaitingRoom = false;
      }
    }
    liveRooms.delete(classId);
  }
  if (cls) {
    cls.isLive = false;
    cls.liveSessionId = null;
    persistStore();
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Public health & bootstrap status
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/bootstrap-status', (_req, res) => {
    const hasAdmin = store.users.some((u) => u.role === 'admin');
    const otpGatewayConfigured = Boolean(process.env.SMS_API_KEY || process.env.SMTP_HOST);
    res.json({ hasAdmin, otpGatewayConfigured });
  });

  // Request OTP (Email or Phone)
  app.post('/api/auth/request-otp', (req, res) => {
    const rawContact = cleanText(req.body?.contact, 120);
    const parsed = normalizeContact(rawContact);
    if (!parsed) {
      res.status(400).json({ error: 'Enter a valid email address or 10-digit phone number.' });
      return;
    }

    const existingOtp = pendingOtps.get(parsed.contact);
    if (existingOtp && Date.now() - existingOtp.lastSentAt < OTP_COOLDOWN_MS) {
      res.status(429).json({ error: 'Please wait a few seconds before requesting another OTP.' });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    pendingOtps.set(parsed.contact, {
      contact: parsed.contact,
      contactType: parsed.type,
      hash: hashOtp(parsed.contact, code),
      expiresAt: Date.now() + OTP_TTL_MS,
      attempts: 0,
      lastSentAt: Date.now(),
    });

    const existingUser = store.users.find((u) => u.contact === parsed.contact);
    const gatewayConfigured = Boolean(process.env.SMS_API_KEY || process.env.SMTP_HOST);

    res.json({
      sent: true,
      contact: parsed.contact,
      contactType: parsed.type,
      isExistingUser: Boolean(existingUser),
      existingRole: existingUser?.role ?? null,
      // Preview OTP returned only when no real SMS/email provider is connected
      previewOtp: gatewayConfigured ? undefined : code,
    });
  });

  // Verify OTP and sign in / register
  app.post('/api/auth/verify-otp', (req, res) => {
    const rawContact = cleanText(req.body?.contact, 120);
    const otp = cleanText(req.body?.otp, 10).replace(/\D/g, '');
    const name = cleanText(req.body?.name, 80);
    const requestedRole = cleanText(req.body?.role, 20) as Role;
    const isMinor = Boolean(req.body?.isMinor);

    const parsed = normalizeContact(rawContact);
    if (!parsed || otp.length !== 6) {
      res.status(400).json({ error: 'Enter a valid contact and 6-digit OTP code.' });
      return;
    }

    const pending = pendingOtps.get(parsed.contact);
    if (!pending || Date.now() > pending.expiresAt) {
      pendingOtps.delete(parsed.contact);
      res.status(400).json({ error: 'OTP expired. Please request a new code.' });
      return;
    }

    if (pending.attempts >= 5) {
      pendingOtps.delete(parsed.contact);
      res.status(429).json({ error: 'Too many incorrect attempts. Request a new OTP.' });
      return;
    }

    const candidateHash = hashOtp(parsed.contact, otp);
    const a = Buffer.from(pending.hash, 'utf8');
    const b = Buffer.from(candidateHash, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      pending.attempts += 1;
      res.status(400).json({ error: 'Incorrect OTP code. Please try again.' });
      return;
    }

    pendingOtps.delete(parsed.contact);

    let user = store.users.find((u) => u.contact === parsed.contact);
    if (!user) {
      const allowedRoles: Role[] = ['student', 'teacher', 'parent'];
      const hasAdmin = store.users.some((u) => u.role === 'admin');
      if (requestedRole === 'admin' && !hasAdmin) {
        // Allowed once for initial platform admin setup
      } else if (!allowedRoles.includes(requestedRole)) {
        res.status(400).json({ error: 'Please select a valid role (Student, Teacher, or Parent).' });
        return;
      }

      if (!name || name.length < 2) {
        res.status(400).json({ error: 'Please enter your full name to create an account.' });
        return;
      }

      const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      let passwordFields: { passwordSalt?: string; passwordHash?: string } = {};
      if (rawPassword) {
        if (rawPassword.length < 6) {
          res.status(400).json({ error: 'Password must be at least 6 characters long.' });
          return;
        }
        const hashed = hashPassword(rawPassword);
        passwordFields = { passwordSalt: hashed.salt, passwordHash: hashed.hash };
      }

      const role: Role = requestedRole === 'admin' && !hasAdmin ? 'admin' : requestedRole;
      const nowIso = new Date().toISOString();
      user = {
        id: generateId('usr'),
        name,
        contact: parsed.contact,
        contactType: parsed.type,
        role,
        // Teachers require admin verification before starting live broadcasts
        verificationStatus: role === 'teacher' ? 'pending' : 'verified',
        active: true,
        isMinor: role === 'student' ? isMinor : false,
        parentConsentGranted: role === 'student' ? !isMinor : true,
        parentConsentBy: null,
        parentConsentAt: null,
        parentLinkCode: role === 'student' ? generateParentLinkCode() : undefined,
        linkedStudentIds: role === 'parent' ? [] : undefined,
        ...passwordFields,
        createdAt: nowIso,
      };
      store.users.push(user);
      persistStore();
    } else if (!user.active) {
      res.status(403).json({ error: 'This account has been suspended by an administrator.' });
      return;
    }

    const token = signSessionToken(user.id);
    res.json({ token, user: sanitizeUser(user) });
  });

  // Create Account with Password
  app.post('/api/auth/register', (req, res) => {
    const rawContact = cleanText(req.body?.contact, 120);
    const name = cleanText(req.body?.name, 80);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const requestedRole = cleanText(req.body?.role, 20) as Role;
    const isMinor = Boolean(req.body?.isMinor);

    const parsed = normalizeContact(rawContact);
    if (!parsed) {
      res.status(400).json({ error: 'Enter a valid email address or 10-digit phone number.' });
      return;
    }
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }
    if (store.users.some((u) => u.contact === parsed.contact)) {
      res.status(409).json({ error: 'An account with this email or phone already exists. Please log in.' });
      return;
    }

    const allowedRoles: Role[] = ['student', 'teacher', 'parent'];
    const hasAdmin = store.users.some((u) => u.role === 'admin');
    if (requestedRole === 'admin' && !hasAdmin) {
      // Allowed once for initial platform admin setup
    } else if (!allowedRoles.includes(requestedRole)) {
      res.status(400).json({ error: 'Please select a valid role (Student, Teacher, or Parent).' });
      return;
    }

    const role: Role = requestedRole === 'admin' && !hasAdmin ? 'admin' : requestedRole;
    const { salt, hash } = hashPassword(password);
    const user: StoredUser = {
      id: generateId('usr'),
      name,
      contact: parsed.contact,
      contactType: parsed.type,
      role,
      verificationStatus: role === 'teacher' ? 'pending' : 'verified',
      active: true,
      isMinor: role === 'student' ? isMinor : false,
      parentConsentGranted: role === 'student' ? !isMinor : true,
      parentConsentBy: null,
      parentConsentAt: null,
      parentLinkCode: role === 'student' ? generateParentLinkCode() : undefined,
      linkedStudentIds: role === 'parent' ? [] : undefined,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    store.users.push(user);
    persistStore();

    const token = signSessionToken(user.id);
    res.status(201).json({ token, user: sanitizeUser(user) });
  });

  // Login with Password
  app.post('/api/auth/login', (req, res) => {
    const rawContact = cleanText(req.body?.contact, 120);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const parsed = normalizeContact(rawContact);
    if (!parsed || !password) {
      res.status(400).json({ error: 'Enter your email/phone and password.' });
      return;
    }

    const user = store.users.find((u) => u.contact === parsed.contact);
    if (!user) {
      res.status(401).json({ error: 'Invalid phone/email or password.' });
      return;
    }
    if (!user.active) {
      res.status(403).json({ error: 'This account has been suspended by an administrator.' });
      return;
    }
    if (!user.passwordHash || !user.passwordSalt) {
      res.status(400).json({ error: 'No password is set for this account yet. Please sign in with OTP.' });
      return;
    }
    if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid phone/email or password.' });
      return;
    }

    const token = signSessionToken(user.id);
    res.json({ token, user: sanitizeUser(user) });
  });

  // Current user session check
  app.get('/api/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: sanitizeUser(req.user!) });
  });

  // Classes list scoped strictly by role
  app.get('/api/classes', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    let visible: ClassRecord[] = [];
    if (user.role === 'teacher') {
      visible = store.classes.filter((c) => c.teacherId === user.id);
    } else if (user.role === 'student') {
      visible = store.classes.filter((c) => c.studentIds.includes(user.id));
    } else if (user.role === 'parent') {
      const childIds = new Set(user.linkedStudentIds || []);
      visible = store.classes.filter((c) => c.studentIds.some((id) => childIds.has(id)));
    } else if (user.role === 'admin') {
      visible = store.classes;
    }
    res.json({ classes: visible });
  });

  // Teacher: create class
  app.post('/api/classes', requireAuth, requireRole('teacher'), (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const title = cleanText(req.body?.title, 80);
    const subject = cleanText(req.body?.subject, 50);
    const grade = cleanText(req.body?.grade, 30);
    const scheduleDay = cleanText(req.body?.scheduleDay, 30) || 'Mon / Wed / Fri';
    const scheduleTime = cleanText(req.body?.scheduleTime, 20) || '10:00 AM';
    const durationMinutes = Math.min(180, Math.max(15, Number(req.body?.durationMinutes) || 45));

    if (!title || !subject) {
      res.status(400).json({ error: 'Class title and subject are required.' });
      return;
    }

    const newClass: ClassRecord = {
      id: generateId('cls'),
      title,
      subject,
      grade: grade || 'General',
      scheduleDay,
      scheduleTime,
      durationMinutes,
      code: generateUniqueClassCode(),
      teacherId: user.id,
      teacherName: user.name,
      studentIds: [],
      locked: false,
      isLive: false,
      liveSessionId: null,
      createdAt: new Date().toISOString(),
    };
    store.classes.push(newClass);
    persistStore();
    res.status(201).json({ cls: newClass });
  });

  // Teacher: toggle lock on class
  app.patch('/api/classes/:classId/lock', requireAuth, requireRole('teacher'), (req: AuthenticatedRequest, res) => {
    const cls = store.classes.find((c) => c.id === req.params.classId && c.teacherId === req.user!.id);
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    cls.locked = Boolean(req.body?.locked);
    persistStore();
    const room = liveRooms.get(cls.id);
    if (room) {
      room.locked = cls.locked;
      broadcastRoomState(cls.id);
    }
    res.json({ cls });
  });

  // Teacher: start live class (requires Admin verification!)
  app.post('/api/classes/:classId/start-live', requireAuth, requireRole('teacher'), (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const cls = store.classes.find((c) => c.id === req.params.classId && c.teacherId === user.id);
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    if (user.verificationStatus !== 'verified') {
      res.status(403).json({
        error: 'Your teacher account must be verified by an Admin before starting a live class.',
        code: 'TEACHER_NOT_VERIFIED',
      });
      return;
    }

    if (!liveRooms.has(cls.id)) {
      const sessionId = generateId('ses');
      const nowIso = new Date().toISOString();
      cls.isLive = true;
      cls.liveSessionId = sessionId;
      persistStore();

      liveRooms.set(cls.id, {
        classId: cls.id,
        sessionId,
        title: cls.title,
        subject: cls.subject,
        teacherId: user.id,
        locked: cls.locked,
        allowStudentDraw: false,
        startedAt: nowIso,
        participants: [],
        waiting: [],
        chat: [],
        polls: [],
        strokes: [],
        recording: {
          requested: false,
          requestedAt: null,
          consents: {},
          active: false,
        },
      });
    }

    res.json({ cls, room: liveRooms.get(cls.id) });
  });

  // Teacher: end live class
  app.post('/api/classes/:classId/end-live', requireAuth, requireRole('teacher'), (req: AuthenticatedRequest, res) => {
    const cls = store.classes.find((c) => c.id === req.params.classId && c.teacherId === req.user!.id);
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    endLiveRoom(cls.id);
    res.json({ ok: true, cls });
  });

  // Student: request to join a class by 6-char code
  app.post('/api/join-requests', requireAuth, requireRole('student'), (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const code = cleanText(req.body?.code, 12).toUpperCase();
    const cls = store.classes.find((c) => c.code === code);
    if (!cls) {
      res.status(404).json({ error: 'No class found with that code. Check the 6-character code and try again.' });
      return;
    }
    if (cls.studentIds.includes(user.id)) {
      res.json({ alreadyEnrolled: true, cls });
      return;
    }
    const existing = store.joinRequests.find(
      (r) => r.classId === cls.id && r.studentId === user.id && r.status === 'pending'
    );
    if (existing) {
      res.json({ alreadyRequested: true, request: existing });
      return;
    }
    const joinReq: JoinRequest = {
      id: generateId('req'),
      classId: cls.id,
      classTitle: cls.title,
      studentId: user.id,
      studentName: user.name,
      studentContact: user.contact,
      status: 'pending',
      requestedAt: new Date().toISOString(),
    };
    store.joinRequests.push(joinReq);
    persistStore();
    res.status(201).json({ request: joinReq });
  });

  // List join requests (Teacher sees their classes; Student sees own)
  app.get('/api/join-requests', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === 'teacher') {
      const teacherClassIds = new Set(
        store.classes.filter((c) => c.teacherId === user.id).map((c) => c.id)
      );
      res.json({
        requests: store.joinRequests.filter((r) => teacherClassIds.has(r.classId)),
      });
      return;
    }
    if (user.role === 'student') {
      res.json({
        requests: store.joinRequests.filter((r) => r.studentId === user.id),
      });
      return;
    }
    res.json({ requests: [] });
  });

  // Teacher: approve or reject join request
  app.patch('/api/join-requests/:requestId', requireAuth, requireRole('teacher'), (req: AuthenticatedRequest, res) => {
    const status = cleanText(req.body?.status, 20);
    if (status !== 'approved' && status !== 'rejected') {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    const joinReq = store.joinRequests.find((r) => r.id === req.params.requestId);
    if (!joinReq) {
      res.status(404).json({ error: 'Join request not found.' });
      return;
    }
    const cls = store.classes.find((c) => c.id === joinReq.classId && c.teacherId === req.user!.id);
    if (!cls) {
      res.status(403).json({ error: 'You do not own this class.' });
      return;
    }
    joinReq.status = status;
    if (status === 'approved' && !cls.studentIds.includes(joinReq.studentId)) {
      cls.studentIds.push(joinReq.studentId);
    }
    persistStore();
    res.json({ request: joinReq, cls });
  });

  // Attendance records scoped by role
  app.get('/api/attendance', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const classIdFilter = cleanText(req.query.classId, 40);
    let records: AttendanceRecord[] = [];
    if (user.role === 'teacher') {
      const teacherClassIds = new Set(
        store.classes.filter((c) => c.teacherId === user.id).map((c) => c.id)
      );
      records = store.attendance.filter((a) => teacherClassIds.has(a.classId));
    } else if (user.role === 'student') {
      records = store.attendance.filter((a) => a.studentId === user.id);
    } else if (user.role === 'parent') {
      const childIds = new Set(user.linkedStudentIds || []);
      records = store.attendance.filter((a) => childIds.has(a.studentId));
    } else if (user.role === 'admin') {
      records = store.attendance;
    }
    if (classIdFilter) {
      records = records.filter((a) => a.classId === classIdFilter);
    }
    res.json({ attendance: records.slice().reverse() });
  });

  // Parent: link child by Parent Link Code
  app.post('/api/parent/link-child', requireAuth, requireRole('parent'), (req: AuthenticatedRequest, res) => {
    const code = cleanText(req.body?.code, 12).toUpperCase();
    const student = store.users.find((u) => u.role === 'student' && u.parentLinkCode === code);
    if (!student) {
      res.status(404).json({ error: 'No student found with that Parent Link Code.' });
      return;
    }
    const parent = req.user!;
    if (!parent.linkedStudentIds) parent.linkedStudentIds = [];
    if (!parent.linkedStudentIds.includes(student.id)) {
      parent.linkedStudentIds.push(student.id);
      persistStore();
    }
    res.json({ student: sanitizeUser(student), parent: sanitizeUser(parent) });
  });

  // Parent: view linked children + marks + fees (strictly view-only)
  app.get('/api/parent/overview', requireAuth, requireRole('parent'), (req: AuthenticatedRequest, res) => {
    const childIds = new Set(req.user!.linkedStudentIds || []);
    const children = store.users.filter((u) => childIds.has(u.id)).map(sanitizeUser);
    const marks = store.marks.filter((m) => childIds.has(m.studentId));
    const fees = store.fees.filter((f) => childIds.has(f.studentId));
    const attendance = store.attendance.filter((a) => childIds.has(a.studentId)).slice().reverse();
    res.json({ children, marks, fees, attendance });
  });

  // Parent: grant or revoke parental consent for a linked minor student
  app.patch('/api/parent/consent/:studentId', requireAuth, requireRole('parent'), (req: AuthenticatedRequest, res) => {
    const parent = req.user!;
    const studentId = req.params.studentId;
    if (!parent.linkedStudentIds?.includes(studentId)) {
      res.status(403).json({ error: 'This student is not linked to your parent account.' });
      return;
    }
    const student = store.users.find((u) => u.id === studentId && u.role === 'student');
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    const granted = Boolean(req.body?.granted);
    student.parentConsentGranted = granted;
    student.parentConsentBy = parent.name;
    student.parentConsentAt = new Date().toISOString();
    persistStore();
    res.json({ student: sanitizeUser(student) });
  });

  // Teacher: record marks or fees for enrolled students (keeps Parent view real)
  app.post('/api/marks', requireAuth, requireRole('teacher'), (req: AuthenticatedRequest, res) => {
    const classId = cleanText(req.body?.classId, 40);
    const studentId = cleanText(req.body?.studentId, 40);
    const title = cleanText(req.body?.title, 80);
    const score = Number(req.body?.score);
    const maxScore = Math.max(1, Number(req.body?.maxScore) || 100);
    const cls = store.classes.find((c) => c.id === classId && c.teacherId === req.user!.id);
    if (!cls || !cls.studentIds.includes(studentId) || !title || Number.isNaN(score) || score < 0 || score > maxScore) {
      res.status(400).json({ error: 'Invalid mark details.' });
      return;
    }
    const student = store.users.find((u) => u.id === studentId);
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    const record: MarkRecord = {
      id: generateId('mrk'),
      classId: cls.id,
      classTitle: cls.title,
      studentId: student.id,
      studentName: student.name,
      title,
      score,
      maxScore,
      recordedAt: new Date().toISOString(),
    };
    store.marks.push(record);
    persistStore();
    res.status(201).json({ mark: record });
  });

  app.get('/api/marks', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === 'teacher') {
      const ids = new Set(store.classes.filter((c) => c.teacherId === user.id).map((c) => c.id));
      res.json({ marks: store.marks.filter((m) => ids.has(m.classId)).slice().reverse() });
      return;
    }
    if (user.role === 'student') {
      res.json({ marks: store.marks.filter((m) => m.studentId === user.id).slice().reverse() });
      return;
    }
    if (user.role === 'parent') {
      const childIds = new Set(user.linkedStudentIds || []);
      res.json({ marks: store.marks.filter((m) => childIds.has(m.studentId)).slice().reverse() });
      return;
    }
    res.json({ marks: store.marks.slice().reverse() });
  });

  // Fee status update (Admin) & view
  app.post('/api/admin/fees', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const studentId = cleanText(req.body?.studentId, 40);
    const term = cleanText(req.body?.term, 40);
    const amountInr = Math.max(0, Number(req.body?.amountInr) || 0);
    const status = cleanText(req.body?.status, 15) as 'paid' | 'due' | 'overdue';
    const student = store.users.find((u) => u.id === studentId && u.role === 'student');
    if (!student || !term || !['paid', 'due', 'overdue'].includes(status)) {
      res.status(400).json({ error: 'Invalid fee record details.' });
      return;
    }
    const fee: FeeRecord = {
      id: generateId('fee'),
      studentId: student.id,
      studentName: student.name,
      term,
      amountInr,
      status,
      updatedAt: new Date().toISOString(),
    };
    store.fees.push(fee);
    persistStore();
    res.status(201).json({ fee });
  });

  // Complaints / Safety Reports (Parent, Student, Teacher can submit; Admin resolves)
  app.post('/api/complaints', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const category = cleanText(req.body?.category, 20) as Complaint['category'];
    const description = cleanText(req.body?.description, 600);
    if (!description || description.length < 10) {
      res.status(400).json({ error: 'Please describe the issue in at least 10 characters.' });
      return;
    }
    const validCategories: Complaint['category'][] = ['safety', 'teacher', 'technical', 'billing', 'other'];
    const complaint: Complaint = {
      id: generateId('cmp'),
      submittedById: user.id,
      submittedByName: user.name,
      submittedByRole: user.role,
      category: validCategories.includes(category) ? category : 'other',
      description,
      status: 'open',
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };
    store.complaints.push(complaint);
    persistStore();
    res.status(201).json({ complaint });
  });

  app.get('/api/complaints', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === 'admin') {
      res.json({ complaints: store.complaints.slice().reverse() });
      return;
    }
    res.json({
      complaints: store.complaints.filter((c) => c.submittedById === user.id).slice().reverse(),
    });
  });

  // Admin: list users, verify teachers, toggle account active status, resolve complaints
  app.get('/api/admin/users', requireAuth, requireRole('admin'), (_req, res) => {
    res.json({ users: store.users.map(sanitizeUser) });
  });

  app.patch('/api/admin/users/:userId/verify', requireAuth, requireRole('admin'), (req, res) => {
    const status = cleanText(req.body?.status, 20);
    if (status !== 'verified' && status !== 'rejected' && status !== 'pending') {
      res.status(400).json({ error: 'Invalid verification status.' });
      return;
    }
    const target = store.users.find((u) => u.id === req.params.userId);
    if (!target || target.role !== 'teacher') {
      res.status(404).json({ error: 'Teacher account not found.' });
      return;
    }
    target.verificationStatus = status;
    persistStore();
    res.json({ user: sanitizeUser(target) });
  });

  app.patch('/api/admin/users/:userId/active', requireAuth, requireRole('admin'), (req, res) => {
    const target = store.users.find((u) => u.id === req.params.userId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.role === 'admin') {
      res.status(400).json({ error: 'Admin accounts cannot be suspended.' });
      return;
    }
    target.active = Boolean(req.body?.active);
    persistStore();
    res.json({ user: sanitizeUser(target) });
  });

  app.patch('/api/admin/complaints/:complaintId', requireAuth, requireRole('admin'), (req, res) => {
    const complaint = store.complaints.find((c) => c.id === req.params.complaintId);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    complaint.status = req.body?.status === 'open' ? 'open' : 'resolved';
    complaint.resolutionNote = cleanText(req.body?.resolutionNote, 300);
    complaint.resolvedAt = complaint.status === 'resolved' ? new Date().toISOString() : null;
    persistStore();
    res.json({ complaint });
  });

  // Teacher: list enrolled students for a class (for marks / overview)
  app.get('/api/classes/:classId/students', requireAuth, requireRole('teacher'), (req: AuthenticatedRequest, res) => {
    const cls = store.classes.find((c) => c.id === req.params.classId && c.teacherId === req.user!.id);
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    const students = store.users
      .filter((u) => cls.studentIds.includes(u.id))
      .map((u) => ({
        id: u.id,
        name: u.name,
        contact: u.contact,
        isMinor: u.isMinor,
        parentConsentGranted: u.parentConsentGranted,
      }));
    res.json({ students });
  });

  // Create HTTP server & attach WebSocket hub on port 3000
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    const client: WsClient = {
      ws,
      user: null,
      roomId: null,
      sessionId: null,
      inWaitingRoom: false,
    };
    wsClients.add(client);

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      // 1. Authenticate over socket frame (never query param)
      if (type === 'auth') {
        const user = verifySessionToken(typeof msg.token === 'string' ? msg.token : null);
        if (!user) {
          sendJson(ws, { type: 'auth:error', error: 'Invalid or expired session.' });
          ws.close();
          return;
        }
        client.user = user;
        sendJson(ws, { type: 'auth:ok', userId: user.id });
        return;
      }

      if (!client.user) {
        sendJson(ws, { type: 'error', error: 'Please authenticate first.' });
        return;
      }

      const user = client.user;
      // Refresh latest user state (for consent/verification changes)
      const freshUser = store.users.find((u) => u.id === user.id);
      if (!freshUser || !freshUser.active) {
        ws.close();
        return;
      }
      client.user = freshUser;

      // 2. Join live room
      if (type === 'room:join') {
        const classId = cleanText(msg.classId, 40);
        const cls = store.classes.find((c) => c.id === classId);
        const room = liveRooms.get(classId);
        if (!cls || !room) {
          sendJson(ws, { type: 'room:error', error: 'This live class has not started yet.' });
          return;
        }

        const isTeacherHost = freshUser.role === 'teacher' && cls.teacherId === freshUser.id;
        const isEnrolledStudent = freshUser.role === 'student' && cls.studentIds.includes(freshUser.id);
        if (!isTeacherHost && !isEnrolledStudent) {
          sendJson(ws, { type: 'room:error', error: 'You are not enrolled in this class.' });
          return;
        }

        // Minor parental consent safety gate
        if (freshUser.role === 'student' && freshUser.isMinor && !freshUser.parentConsentGranted) {
          sendJson(ws, {
            type: 'room:error',
            error: 'Parental consent is required before joining a live class.',
          });
          return;
        }

        // Locked class safety gate
        if (!isTeacherHost && room.locked) {
          sendJson(ws, { type: 'room:error', error: 'This class is currently locked by the teacher.' });
          return;
        }

        client.roomId = classId;
        client.sessionId = room.sessionId;

        if (isTeacherHost) {
          client.inWaitingRoom = false;
          if (!room.participants.some((p) => p.userId === freshUser.id)) {
            room.participants.push({
              userId: freshUser.id,
              name: freshUser.name,
              role: freshUser.role,
              muted: false,
              videoOn: true,
              screenSharing: false,
              handRaised: false,
              handRaisedAt: null,
              lowDataMode: Boolean(msg.lowDataMode),
              joinedAt: new Date().toISOString(),
            });
          }
          sendJson(ws, { type: 'room:admitted', room });
          broadcastRoomState(classId);
          return;
        }

        // Students ALWAYS enter the Waiting Room first (unless already admitted)
        const alreadyAdmitted = room.participants.some((p) => p.userId === freshUser.id);
        if (alreadyAdmitted) {
          client.inWaitingRoom = false;
          sendJson(ws, { type: 'room:admitted', room });
          broadcastRoomState(classId);
          return;
        }

        client.inWaitingRoom = true;
        if (!room.waiting.some((w) => w.userId === freshUser.id)) {
          room.waiting.push({
            userId: freshUser.id,
            name: freshUser.name,
            role: freshUser.role,
            requestedAt: new Date().toISOString(),
          });
        }
        sendJson(ws, { type: 'room:waiting', classId, title: room.title });
        broadcastRoomState(classId);
        return;
      }

      if (!client.roomId) return;
      const classId = client.roomId;
      const room = liveRooms.get(classId);
      const cls = store.classes.find((c) => c.id === classId);
      if (!room || !cls) return;
      const isHost = freshUser.role === 'teacher' && room.teacherId === freshUser.id;

      // 3. Waiting room controls (Host only)
      if (type === 'waiting:admit' && isHost) {
        const targetId = cleanText(msg.userId, 40);
        const targetWaiting = room.waiting.find((w) => w.userId === targetId);
        if (!targetWaiting) return;
        room.waiting = room.waiting.filter((w) => w.userId !== targetId);
        const participant: LiveParticipant = {
          userId: targetWaiting.userId,
          name: targetWaiting.name,
          role: targetWaiting.role,
          muted: true, // Safe default: start students muted
          videoOn: true,
          screenSharing: false,
          handRaised: false,
          handRaisedAt: null,
          lowDataMode: false,
          joinedAt: new Date().toISOString(),
        };
        if (!room.participants.some((p) => p.userId === targetId)) {
          room.participants.push(participant);
        }
        const targetUser = store.users.find((u) => u.id === targetId);
        if (targetUser && targetUser.role === 'student') {
          recordAttendanceJoin(cls, room.sessionId, targetUser, room.startedAt);
        }
        for (const c of wsClients) {
          if (c.roomId === classId && c.user?.id === targetId) {
            c.inWaitingRoom = false;
            sendJson(c.ws, { type: 'room:admitted', room });
          }
        }
        evaluateRecordingConsent(room);
        broadcastRoomState(classId);
        return;
      }

      if (type === 'waiting:admit_all' && isHost) {
        const toAdmit = [...room.waiting];
        room.waiting = [];
        for (const targetWaiting of toAdmit) {
          if (!room.participants.some((p) => p.userId === targetWaiting.userId)) {
            room.participants.push({
              userId: targetWaiting.userId,
              name: targetWaiting.name,
              role: targetWaiting.role,
              muted: true,
              videoOn: true,
              screenSharing: false,
              handRaised: false,
              handRaisedAt: null,
              lowDataMode: false,
              joinedAt: new Date().toISOString(),
            });
          }
          const targetUser = store.users.find((u) => u.id === targetWaiting.userId);
          if (targetUser && targetUser.role === 'student') {
            recordAttendanceJoin(cls, room.sessionId, targetUser, room.startedAt);
          }
          for (const c of wsClients) {
            if (c.roomId === classId && c.user?.id === targetWaiting.userId) {
              c.inWaitingRoom = false;
              sendJson(c.ws, { type: 'room:admitted', room });
            }
          }
        }
        evaluateRecordingConsent(room);
        broadcastRoomState(classId);
        return;
      }

      if (type === 'waiting:reject' && isHost) {
        const targetId = cleanText(msg.userId, 40);
        room.waiting = room.waiting.filter((w) => w.userId !== targetId);
        for (const c of wsClients) {
          if (c.roomId === classId && c.user?.id === targetId) {
            c.roomId = null;
            c.inWaitingRoom = false;
            sendJson(c.ws, { type: 'room:removed', reason: 'Your request to enter was declined.' });
          }
        }
        broadcastRoomState(classId);
        return;
      }

      // Block non-admitted waiting room users from sending in-class events
      if (client.inWaitingRoom) return;

      // 4. Participant state updates (self)
      if (type === 'participant:update') {
        const p = room.participants.find((item) => item.userId === freshUser.id);
        if (!p) return;
        if (typeof msg.muted === 'boolean') p.muted = msg.muted;
        if (typeof msg.videoOn === 'boolean') p.videoOn = msg.videoOn;
        if (typeof msg.lowDataMode === 'boolean') p.lowDataMode = msg.lowDataMode;
        if (typeof msg.screenSharing === 'boolean' && isHost) p.screenSharing = msg.screenSharing;
        if (typeof msg.handRaised === 'boolean') {
          p.handRaised = msg.handRaised;
          p.handRaisedAt = msg.handRaised ? new Date().toISOString() : null;
        }
        broadcastRoomState(classId);
        return;
      }

      // 5. Teacher controls
      if (type === 'control:mute_all' && isHost) {
        for (const p of room.participants) {
          if (p.role !== 'teacher') {
            p.muted = true;
          }
        }
        broadcastRoom(classId, { type: 'control:muted_by_host' });
        broadcastRoomState(classId);
        return;
      }

      if (type === 'control:mute_user' && isHost) {
        const targetId = cleanText(msg.userId, 40);
        const p = room.participants.find((item) => item.userId === targetId);
        if (p) {
          p.muted = true;
          sendToUserInRoom(classId, targetId, { type: 'control:muted_by_host' });
          broadcastRoomState(classId);
        }
        return;
      }

      if (type === 'control:remove_user' && isHost) {
        const targetId = cleanText(msg.userId, 40);
        if (targetId === room.teacherId) return;
        room.participants = room.participants.filter((item) => item.userId !== targetId);
        closeAttendanceEntry(classId, room.sessionId, targetId);
        for (const c of wsClients) {
          if (c.roomId === classId && c.user?.id === targetId) {
            c.roomId = null;
            c.inWaitingRoom = false;
            sendJson(c.ws, { type: 'room:removed', reason: 'Removed from class by the teacher.' });
          }
        }
        evaluateRecordingConsent(room);
        broadcastRoomState(classId);
        return;
      }

      if (type === 'control:toggle_lock' && isHost) {
        room.locked = Boolean(msg.locked);
        cls.locked = room.locked;
        persistStore();
        broadcastRoomState(classId);
        return;
      }

      if (type === 'control:toggle_student_draw' && isHost) {
        room.allowStudentDraw = Boolean(msg.allow);
        broadcastRoomState(classId);
        return;
      }

      // 6. Recording with explicit consent from ALL participants
      if (type === 'recording:request' && isHost) {
        const start = Boolean(msg.start);
        if (start) {
          room.recording = {
            requested: true,
            requestedAt: new Date().toISOString(),
            consents: { [freshUser.id]: true },
            active: false,
          };
          evaluateRecordingConsent(room);
        } else {
          room.recording = {
            requested: false,
            requestedAt: null,
            consents: {},
            active: false,
          };
        }
        broadcastRoomState(classId);
        return;
      }

      if (type === 'recording:consent') {
        if (!room.recording.requested) return;
        const agreed = Boolean(msg.agreed);
        room.recording.consents[freshUser.id] = agreed;
        evaluateRecordingConsent(room);
        broadcastRoomState(classId);
        return;
      }

      // 7. Public Class Chat ONLY (NO private teacher-student DM allowed!)
      if (type === 'chat:send') {
        const text = cleanText(msg.text, 400);
        if (!text) return;
        // Reject any attempted recipientId field to enforce safety rule strictly
        if (msg.recipientId || msg.toUserId || msg.private) {
          sendJson(ws, {
            type: 'error',
            error: 'Private teacher-student chat is disabled for student safety.',
          });
          return;
        }
        const chatMsg: ChatMessage = {
          id: generateId('msg'),
          roomId: classId,
          senderId: freshUser.id,
          senderName: freshUser.name,
          senderRole: freshUser.role,
          text,
          sentAt: new Date().toISOString(),
        };
        room.chat.push(chatMsg);
        if (room.chat.length > 200) room.chat.shift();
        broadcastRoom(classId, { type: 'chat:new', message: chatMsg });
        return;
      }

      // 8. Live Polls
      if (type === 'poll:create' && isHost) {
        const question = cleanText(msg.question, 160);
        const rawOptions = Array.isArray(msg.options) ? msg.options : [];
        const options = rawOptions
          .map((o) => cleanText(o, 80))
          .filter(Boolean)
          .slice(0, 5);
        if (!question || options.length < 2) return;
        const poll: LivePoll = {
          id: generateId('poll'),
          roomId: classId,
          question,
          options: options.map((label, idx) => ({
            id: `opt_${idx}`,
            label,
            votes: 0,
          })),
          voters: {},
          active: true,
          createdAt: new Date().toISOString(),
        };
        room.polls.unshift(poll);
        broadcastRoomState(classId);
        return;
      }

      if (type === 'poll:vote') {
        const pollId = cleanText(msg.pollId, 40);
        const optionId = cleanText(msg.optionId, 20);
        const poll = room.polls.find((p) => p.id === pollId && p.active);
        if (!poll) return;
        if (poll.voters[freshUser.id]) return; // one vote per participant
        const opt = poll.options.find((o) => o.id === optionId);
        if (!opt) return;
        poll.voters[freshUser.id] = optionId;
        opt.votes += 1;
        broadcastRoomState(classId);
        return;
      }

      if (type === 'poll:close' && isHost) {
        const pollId = cleanText(msg.pollId, 40);
        const poll = room.polls.find((p) => p.id === pollId);
        if (poll) {
          poll.active = false;
          broadcastRoomState(classId);
        }
        return;
      }

      // 9. Collaborative Whiteboard
      if (type === 'wb:stroke') {
        if (!isHost && !room.allowStudentDraw) return;
        const rawStroke = msg.stroke as Partial<WhiteboardStroke> | undefined;
        if (!rawStroke || !Array.isArray(rawStroke.points) || rawStroke.points.length === 0) return;
        const stroke: WhiteboardStroke = {
          id: cleanText(rawStroke.id, 40) || generateId('str'),
          userId: freshUser.id,
          color: cleanText(rawStroke.color, 20) || '#0f172a',
          size: Math.min(24, Math.max(1, Number(rawStroke.size) || 3)),
          tool: rawStroke.tool === 'eraser' ? 'eraser' : 'pen',
          points: rawStroke.points.slice(0, 600).map((pt) => ({
            x: Math.max(0, Math.min(1, Number(pt.x) || 0)),
            y: Math.max(0, Math.min(1, Number(pt.y) || 0)),
          })),
        };
        if (!room.strokes.some((s) => s.id === stroke.id)) {
          room.strokes.push(stroke);
          if (room.strokes.length > 400) room.strokes.shift();
        }
        broadcastRoom(classId, { type: 'wb:stroke', stroke });
        return;
      }

      if (type === 'wb:clear' && isHost) {
        room.strokes = [];
        broadcastRoom(classId, { type: 'wb:clear' });
        return;
      }

      // 10. WebRTC P2P Signaling Relay (video/audio/screen share)
      if (type === 'rtc:offer' || type === 'rtc:answer' || type === 'rtc:ice') {
        const targetId = cleanText(msg.targetId, 40);
        if (!targetId) return;
        sendToUserInRoom(classId, targetId, {
          type,
          fromId: freshUser.id,
          data: msg.data,
        });
        return;
      }

      // 11. Explicit leave
      if (type === 'room:leave') {
        if (freshUser.role === 'student') {
          closeAttendanceEntry(classId, room.sessionId, freshUser.id);
        }
        room.participants = room.participants.filter((p) => p.userId !== freshUser.id);
        room.waiting = room.waiting.filter((w) => w.userId !== freshUser.id);
        client.roomId = null;
        client.sessionId = null;
        client.inWaitingRoom = false;
        evaluateRecordingConsent(room);
        broadcastRoomState(classId);
        return;
      }
    });

    ws.on('close', () => {
      if (client.roomId && client.user) {
        const room = liveRooms.get(client.roomId);
        if (room) {
          if (client.user.role === 'student' && !client.inWaitingRoom) {
            closeAttendanceEntry(client.roomId, room.sessionId, client.user.id);
          }
          room.participants = room.participants.filter((p) => p.userId !== client.user!.id);
          room.waiting = room.waiting.filter((w) => w.userId !== client.user!.id);
          evaluateRecordingConsent(room);
          broadcastRoomState(client.roomId);
        }
      }
      wsClients.delete(client);
    });
  });

  // Frontend serving (Vite dev middleware in dev, dist/ static in prod)
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Abstraction classes server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
