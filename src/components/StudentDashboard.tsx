import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ShieldAlert, Video } from 'lucide-react';
import { api } from '../api.ts';
import { getCopy } from '../i18n.ts';
import type {
  AttendanceRecord,
  ClassRecord,
  JoinRequest,
  Language,
  MarkRecord,
  User,
} from '../types.ts';

interface StudentDashboardProps {
  user: User;
  lang: Language;
  activeTab: string;
  initialJoinCode?: string;
  onEnterLiveClass: (cls: ClassRecord) => void;
}

export function StudentDashboard({
  user,
  lang,
  activeTab,
  initialJoinCode,
  onEnterLiveClass,
}: StudentDashboardProps) {
  const t = getCopy(lang);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [marks, setMarks] = useState<MarkRecord[]>([]);
  const [joinCode, setJoinCode] = useState(initialJoinCode || '');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);

  // Complaint form
  const [complaintDesc, setComplaintDesc] = useState('');
  const [complaintSent, setComplaintSent] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [clsRes, reqRes, attRes, mrkRes] = await Promise.all([
        api.getClasses(),
        api.getJoinRequests(),
        api.getAttendance(),
        api.getMarks(),
      ]);
      setClasses(clsRes.classes);
      setRequests(reqRes.requests);
      setAttendance(attRes.attendance);
      setMarks(mrkRes.marks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load classes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const res = await api.requestJoinClass(joinCode.trim().toUpperCase());
      if (res.alreadyEnrolled) {
        setNotice(t.student.alreadyEnrolled);
      } else {
        setNotice(t.student.requestSent);
        setJoinCode('');
        await loadData();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join class.');
    }
  }

  async function handleCopyParentCode() {
    if (!user.parentLinkCode) return;
    try {
      await navigator.clipboard.writeText(user.parentLinkCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleSubmitComplaint(e: React.FormEvent) {
    e.preventDefault();
    setComplaintSent(false);
    setError(null);
    try {
      await api.submitComplaint({ category: 'safety', description: complaintDesc });
      setComplaintDesc('');
      setComplaintSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    }
  }

  const needsConsent = Boolean(user.isMinor && !user.parentConsentGranted);

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        {lang === 'hi' ? 'लोड हो रहा है...' : 'Loading workspace...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {needsConsent && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-sm text-amber-900">
              <div className="font-semibold">{t.student.consentNeededTitle}</div>
              <p className="text-amber-800 mt-1">{t.student.consentNeededDesc}</p>
            </div>
          </div>
          {user.parentLinkCode && (
            <button
              type="button"
              onClick={handleCopyParentCode}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 font-mono text-sm font-semibold flex items-center gap-2 shrink-0 whitespace-nowrap"
            >
              <span>{user.parentLinkCode}</span>
              {copiedCode ? <Check className="w-4 h-4 text-[#0f766e]" /> : <Copy className="w-4 h-4" />}
            </button>
          )}
        </div>
      )}

      {error && (
        <p className="bg-rose-50 border border-rose-200 text-rose-800 text-sm rounded-xl px-4 py-3">
          {error}
        </p>
      )}
      {notice && (
        <p className="bg-[#f0fdfa] border border-[#ccfbf1] text-[#115e59] text-sm rounded-xl px-4 py-3">
          {notice}
        </p>
      )}

      {activeTab === 'classes' && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {t.student.title}
              </h1>
              {user.parentLinkCode && (
                <p className="text-xs text-slate-500 mt-1 tabular-nums">
                  {t.student.parentCodeLabel}:{' '}
                  <button
                    type="button"
                    onClick={handleCopyParentCode}
                    className="font-mono font-semibold text-slate-800 hover:underline"
                  >
                    {user.parentLinkCode}
                  </button>
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={loadData}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {lang === 'hi' ? 'रिफ्रेश करें' : 'Refresh status'}
            </button>
          </div>

          <form
            onSubmit={handleJoinByCode}
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row gap-3"
          >
            <input
              required
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
              placeholder={t.student.joinCodePlaceholder}
              className="flex-1 min-h-[46px] px-3.5 rounded-xl border border-slate-300 font-mono text-sm tracking-widest uppercase tabular-nums focus:outline-none focus:border-[#0f766e]"
            />
            <button
              type="submit"
              className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold whitespace-nowrap shrink-0"
            >
              {t.student.joinButton}
            </button>
          </form>

          <div className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">{t.student.timetableTitle}</h2>
            {classes.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
                {t.student.noClasses}
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-4">
                {classes.map((cls) => (
                  <div
                    key={cls.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-lg font-semibold text-slate-900">{cls.title}</h3>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            cls.isLive ? 'text-[#0f766e]' : 'text-slate-400'
                          }`}
                        >
                          {cls.isLive ? t.teacher.liveNow : t.student.waitingHost}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1 tabular-nums">
                        {cls.teacherName} · {cls.subject} · {cls.scheduleDay} · {cls.scheduleTime}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={!cls.isLive || needsConsent || cls.locked}
                      onClick={() => onEnterLiveClass(cls)}
                      className="w-full min-h-[46px] px-4 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <Video className="w-4 h-4" aria-hidden="true" />
                      <span>
                        {cls.locked
                          ? t.teacher.locked
                          : cls.isLive
                          ? t.student.joinLive
                          : t.student.waitingHost}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {requests.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold text-slate-900">{t.student.pendingRequests}</h2>
              <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
                {requests.map((req) => (
                  <div key={req.id} className="p-4 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-medium text-slate-900">{req.classTitle}</div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {new Date(req.requestedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-slate-700 capitalize">
                      {req.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {activeTab === 'attendance' && (
        <section className="space-y-6">
          <div className="space-y-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {t.student.attendanceTitle}
            </h1>
            {attendance.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
                {t.teacher.noAttendance}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
                {attendance.map((a) => (
                  <div key={a.id} className="p-4 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-medium text-slate-900">{a.classTitle}</div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {new Date(a.joinedAt).toLocaleString()} · {a.durationMinutes} min
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-slate-700 capitalize">
                      {a.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">{t.student.marksTitle}</h2>
            {marks.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                {t.student.noMarks}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
                {marks.map((m) => (
                  <div key={m.id} className="p-4 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-medium text-slate-900">{m.title}</div>
                      <div className="text-xs text-slate-500">{m.classTitle}</div>
                    </div>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {m.score}/{m.maxScore}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {activeTab === 'safety' && (
        <section className="space-y-4 max-w-xl">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t.student.reportIssue}
          </h1>
          <form
            onSubmit={handleSubmitComplaint}
            className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
          >
            <textarea
              required
              rows={4}
              value={complaintDesc}
              onChange={(e) => setComplaintDesc(e.target.value)}
              placeholder={t.parent.complaintPlaceholder}
              className="w-full p-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0f766e]"
            />
            {complaintSent && (
              <p className="text-sm text-[#0f766e] font-medium">{t.parent.reportSent}</p>
            )}
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold"
            >
              {t.parent.submitComplaint}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
