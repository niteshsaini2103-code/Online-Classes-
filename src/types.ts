export type Role = 'teacher' | 'student' | 'parent' | 'admin';

export type Language = 'en' | 'hi';

export type VerificationStatus = 'verified' | 'pending' | 'rejected';

export interface User {
  id: string;
  name: string;
  contact: string; // email or phone
  contactType: 'email' | 'phone';
  role: Role;
  verificationStatus: VerificationStatus;
  active: boolean;
  isMinor?: boolean;
  parentConsentGranted?: boolean;
  parentConsentBy?: string | null;
  parentConsentAt?: string | null;
  parentLinkCode?: string; // for students so parents can link
  linkedStudentIds?: string[]; // for parents
  hasPassword?: boolean;
  createdAt: string;
}

export interface ClassRecord {
  id: string;
  title: string;
  subject: string;
  grade: string;
  scheduleDay: string;
  scheduleTime: string;
  durationMinutes: number;
  code: string;
  teacherId: string;
  teacherName: string;
  studentIds: string[];
  locked: boolean;
  isLive: boolean;
  liveSessionId?: string | null;
  createdAt: string;
}

export interface JoinRequest {
  id: string;
  classId: string;
  classTitle: string;
  studentId: string;
  studentName: string;
  studentContact: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: string;
}

export interface AttendanceRecord {
  id: string;
  classId: string;
  classTitle: string;
  sessionId: string;
  studentId: string;
  studentName: string;
  joinedAt: string;
  leftAt: string | null;
  durationMinutes: number;
  status: 'present' | 'late';
}

export interface MarkRecord {
  id: string;
  classId: string;
  classTitle: string;
  studentId: string;
  studentName: string;
  title: string;
  score: number;
  maxScore: number;
  recordedAt: string;
}

export interface FeeRecord {
  id: string;
  studentId: string;
  studentName: string;
  term: string;
  amountInr: number;
  status: 'paid' | 'due' | 'overdue';
  updatedAt: string;
}

export interface Complaint {
  id: string;
  submittedById: string;
  submittedByName: string;
  submittedByRole: Role;
  category: 'safety' | 'teacher' | 'technical' | 'billing' | 'other';
  description: string;
  status: 'open' | 'resolved';
  resolutionNote?: string;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderRole: Role;
  text: string;
  sentAt: string;
}

export interface PollOption {
  id: string;
  label: string;
  votes: number;
}

export interface LivePoll {
  id: string;
  roomId: string;
  question: string;
  options: PollOption[];
  voters: Record<string, string>; // userId -> optionId
  active: boolean;
  createdAt: string;
}

export interface StrokePoint {
  x: number;
  y: number;
}

export interface WhiteboardStroke {
  id: string;
  userId: string;
  color: string;
  size: number;
  tool: 'pen' | 'eraser';
  points: StrokePoint[];
}

export interface LiveParticipant {
  userId: string;
  name: string;
  role: Role;
  muted: boolean;
  videoOn: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  handRaisedAt: string | null;
  lowDataMode: boolean;
  joinedAt: string;
}

export interface WaitingUser {
  userId: string;
  name: string;
  role: Role;
  requestedAt: string;
}

export interface RecordingConsentState {
  requested: boolean;
  requestedAt: string | null;
  consents: Record<string, boolean>; // userId -> true/false
  active: boolean;
}

export interface LiveRoomState {
  classId: string;
  sessionId: string;
  title: string;
  subject: string;
  teacherId: string;
  locked: boolean;
  allowStudentDraw: boolean;
  startedAt: string;
  participants: LiveParticipant[];
  waiting: WaitingUser[];
  chat: ChatMessage[];
  polls: LivePoll[];
  strokes: WhiteboardStroke[];
  recording: RecordingConsentState;
}
