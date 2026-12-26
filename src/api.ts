import type {
  AttendanceRecord,
  ClassRecord,
  Complaint,
  FeeRecord,
  JoinRequest,
  LiveRoomState,
  MarkRecord,
  Role,
  User,
} from './types.ts';

let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) {
    const err = new Error(data.error || 'Request failed') as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export const api = {
  bootstrapStatus: () =>
    apiFetch<{ hasAdmin: boolean; otpGatewayConfigured: boolean }>('/api/auth/bootstrap-status'),

  requestOtp: (contact: string) =>
    apiFetch<{
      sent: boolean;
      contact: string;
      contactType: 'email' | 'phone';
      isExistingUser: boolean;
      existingRole: Role | null;
      previewOtp?: string;
    }>('/api/auth/request-otp', {
      method: 'POST',
      body: JSON.stringify({ contact }),
    }),

  verifyOtp: (payload: {
    contact: string;
    otp: string;
    name?: string;
    role?: Role;
    isMinor?: boolean;
    password?: string;
  }) =>
    apiFetch<{ token: string; user: User }>('/api/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  registerWithPassword: (payload: {
    contact: string;
    password: string;
    name: string;
    role: Role;
    isMinor?: boolean;
  }) =>
    apiFetch<{ token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  loginWithPassword: (payload: { contact: string; password: string }) =>
    apiFetch<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMe: () => apiFetch<{ user: User }>('/api/me'),

  getClasses: () => apiFetch<{ classes: ClassRecord[] }>('/api/classes'),

  createClass: (payload: {
    title: string;
    subject: string;
    grade: string;
    scheduleDay: string;
    scheduleTime: string;
    durationMinutes: number;
  }) =>
    apiFetch<{ cls: ClassRecord }>('/api/classes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleClassLock: (classId: string, locked: boolean) =>
    apiFetch<{ cls: ClassRecord }>(`/api/classes/${classId}/lock`, {
      method: 'PATCH',
      body: JSON.stringify({ locked }),
    }),

  startLiveClass: (classId: string) =>
    apiFetch<{ cls: ClassRecord; room: LiveRoomState }>(`/api/classes/${classId}/start-live`, {
      method: 'POST',
    }),

  endLiveClass: (classId: string) =>
    apiFetch<{ ok: boolean; cls: ClassRecord }>(`/api/classes/${classId}/end-live`, {
      method: 'POST',
    }),

  getClassStudents: (classId: string) =>
    apiFetch<{
      students: Array<{
        id: string;
        name: string;
        contact: string;
        isMinor?: boolean;
        parentConsentGranted?: boolean;
      }>;
    }>(`/api/classes/${classId}/students`),

  requestJoinClass: (code: string) =>
    apiFetch<{
      alreadyEnrolled?: boolean;
      alreadyRequested?: boolean;
      cls?: ClassRecord;
      request?: JoinRequest;
    }>('/api/join-requests', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  getJoinRequests: () => apiFetch<{ requests: JoinRequest[] }>('/api/join-requests'),

  decideJoinRequest: (requestId: string, status: 'approved' | 'rejected') =>
    apiFetch<{ request: JoinRequest; cls: ClassRecord }>(`/api/join-requests/${requestId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  getAttendance: (classId?: string) =>
    apiFetch<{ attendance: AttendanceRecord[] }>(
      classId ? `/api/attendance?classId=${encodeURIComponent(classId)}` : '/api/attendance'
    ),

  linkChild: (code: string) =>
    apiFetch<{ student: User; parent: User }>('/api/parent/link-child', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  getParentOverview: () =>
    apiFetch<{
      children: User[];
      marks: MarkRecord[];
      fees: FeeRecord[];
      attendance: AttendanceRecord[];
    }>('/api/parent/overview'),

  setParentConsent: (studentId: string, granted: boolean) =>
    apiFetch<{ student: User }>(`/api/parent/consent/${studentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ granted }),
    }),

  getMarks: () => apiFetch<{ marks: MarkRecord[] }>('/api/marks'),

  addMark: (payload: {
    classId: string;
    studentId: string;
    title: string;
    score: number;
    maxScore: number;
  }) =>
    apiFetch<{ mark: MarkRecord }>('/api/marks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getComplaints: () => apiFetch<{ complaints: Complaint[] }>('/api/complaints'),

  submitComplaint: (payload: { category: Complaint['category']; description: string }) =>
    apiFetch<{ complaint: Complaint }>('/api/complaints', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminGetUsers: () => apiFetch<{ users: User[] }>('/api/admin/users'),

  adminVerifyTeacher: (userId: string, status: 'verified' | 'rejected' | 'pending') =>
    apiFetch<{ user: User }>(`/api/admin/users/${userId}/verify`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  adminSetUserActive: (userId: string, active: boolean) =>
    apiFetch<{ user: User }>(`/api/admin/users/${userId}/active`, {
      method: 'PATCH',
      body: JSON.stringify({ active }),
    }),

  adminResolveComplaint: (
    complaintId: string,
    status: 'open' | 'resolved',
    resolutionNote: string
  ) =>
    apiFetch<{ complaint: Complaint }>(`/api/admin/complaints/${complaintId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, resolutionNote }),
    }),

  adminAddFee: (payload: {
    studentId: string;
    term: string;
    amountInr: number;
    status: 'paid' | 'due' | 'overdue';
  }) =>
    apiFetch<{ fee: FeeRecord }>('/api/admin/fees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
