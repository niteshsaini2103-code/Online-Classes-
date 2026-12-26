import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Lock,
  Plus,
  ShieldAlert,
  Unlock,
  Video,
  X,
} from 'lucide-react';
import { api } from '../api.ts';
import { getCopy } from '../i18n.ts';
import type {
  AttendanceRecord,
  ClassRecord,
  JoinRequest,
  Language,
  User,
} from '../types.ts';

interface TeacherDashboardProps {
  user: User;
  lang: Language;
  activeTab: string;
  onEnterLiveClass: (cls: ClassRecord) => void;
}

export function TeacherDashboard({
  user,
  lang,
  activeTab,
  onEnterLiveClass,
}: TeacherDashboardProps) {
  const t = getCopy(lang);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Create class form
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [grade, setGrade] = useState('');
  const [scheduleDay, setScheduleDay] = useState('Mon / Wed / Fri');
  const [scheduleTime, setScheduleTime] = useState('10:00 AM');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [submitting, setSubmitting] = useState(false);

  // Quick mark form
  const [markClassId, setMarkClassId] = useState('');
  const [classStudents, setClassStudents] = useState<Array<{ id: string; name: string }>>([]);
  const [markStudentId, setMarkStudentId] = useState('');
  const [markTitle, setMarkTitle] = useState('');
  const [markScore, setMarkScore] = useState('');
  const [markMax, setMarkMax] = useState('100');
  const [markNotice, setMarkNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [clsRes, reqRes, attRes] = await Promise.all([
        api.getClasses(),
        api.getJoinRequests(),
        api.getAttendance(),
      ]);
      setClasses(clsRes.classes);
      setRequests(reqRes.requests);
      setAttendance(attRes.attendance);
      if (!markClassId && clsRes.classes.length > 0) {
        setMarkClassId(clsRes.classes[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [markClassId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!markClassId || activeTab !== 'attendance') return;
    api
      .getClassStudents(markClassId)
      .then((res) => {
        setClassStudents(res.students);
        if (res.students.length > 0) setMarkStudentId(res.students[0].id);
        else setMarkStudentId('');
      })
      .catch(() => setClassStudents([]));
  }, [markClassId, activeTab]);

  async function handleCreateClass(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.createClass({
        title,
        subject,
        grade,
        scheduleDay,
        scheduleTime,
        durationMinutes,
      });
      setClasses((prev) => [res.cls, ...prev]);
      setTitle('');
      setSubject('');
      setGrade('');
      setShowCreate(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create class.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStartLive(cls: ClassRecord) {
    setError(null);
    try {
      const res = await api.startLiveClass(cls.id);
      setClasses((prev) => prev.map((c) => (c.id === cls.id ? res.cls : c)));
      onEnterLiveClass(res.cls);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start live class.');
    }
  }

  async function handleToggleLock(cls: ClassRecord) {
    try {
      const res = await api.toggleClassLock(cls.id, !cls.locked);
      setClasses((prev) => prev.map((c) => (c.id === cls.id ? res.cls : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update lock.');
    }
  }

  async function handleRequestDecision(requestId: string, status: 'approved' | 'rejected') {
    try {
      const res = await api.decideJoinRequest(requestId, status);
      setRequests((prev) => prev.map((r) => (r.id === requestId ? res.request : r)));
      setClasses((prev) => prev.map((c) => (c.id === res.cls.id ? res.cls : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  }

  async function handleCopy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors in restricted frames
    }
  }

  function csvCell(value: string): string {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  function handleExportCsv() {
    const headers = ['Class', 'Student', 'Joined At', 'Left At', 'Minutes', 'Status'];
    const rows = attendance.map((a) => [
      csvCell(a.classTitle),
      csvCell(a.studentName),
      csvCell(new Date(a.joinedAt).toLocaleString()),
      csvCell(a.leftAt ? new Date(a.leftAt).toLocaleString() : 'In session'),
      csvCell(String(a.durationMinutes)),
      csvCell(a.status),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'attendance-report.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleSaveMark(e: React.FormEvent) {
    e.preventDefault();
    setMarkNotice(null);
    setError(null);
    try {
      await api.addMark({
        classId: markClassId,
        studentId: markStudentId,
        title: markTitle,
        score: Number(markScore),
        maxScore: Number(markMax) || 100,
      });
      setMarkTitle('');
      setMarkScore('');
      setMarkNotice(lang === 'hi' ? 'अंक सहेजे गए।' : 'Mark saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save mark.');
    }
  }

  const pendingRequests = requests.filter((r) => r.status === 'pending');

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        {lang === 'hi' ? 'लोड हो रहा है...' : 'Loading workspace...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {user.verificationStatus !== 'verified' && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-sm text-amber-900">
            <div className="font-semibold">
              {user.verificationStatus === 'rejected'
                ? t.teacher.verificationRejectedTitle
                : t.teacher.verificationPendingTitle}
            </div>
            <p className="text-amber-800 mt-1">
              {user.verificationStatus === 'rejected'
                ? t.teacher.verificationRejectedDesc
                : t.teacher.verificationPendingDesc}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 text-sm rounded-xl px-4 py-3 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-700 hover:text-rose-900 p-1"
            aria-label="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {activeTab === 'classes' && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {t.teacher.title}
              </h1>
              <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
                {classes.length} {t.nav.classes.toLowerCase()} · {pendingRequests.length}{' '}
                {t.nav.requests.toLowerCase()}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{t.teacher.createClass}</span>
            </button>
          </div>

          {showCreate && (
            <form
              onSubmit={handleCreateClass}
              className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.teacher.classTitle}
                  </label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={lang === 'hi' ? 'उदा. कक्षा 10 गणित' : 'e.g. Grade 10 Algebra'}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0f766e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.teacher.subject}
                  </label>
                  <input
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder={lang === 'hi' ? 'उदा. गणित' : 'e.g. Mathematics'}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0f766e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.teacher.grade}
                  </label>
                  <input
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    placeholder={lang === 'hi' ? 'उदा. बैच A' : 'e.g. Batch A'}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0f766e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.teacher.day}
                  </label>
                  <input
                    value={scheduleDay}
                    onChange={(e) => setScheduleDay(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0f766e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.teacher.time}
                  </label>
                  <input
                    value={scheduleTime}
                    onChange={(e) => setScheduleTime(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0f766e]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.teacher.duration}
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={180}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums focus:outline-none focus:border-[#0f766e]"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.teacher.cancel}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {t.teacher.saveClass}
                </button>
              </div>
            </form>
          )}

          {classes.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
              {t.teacher.noClasses}
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {classes.map((cls) => {
                const inviteLink = `${window.location.origin}?join=${cls.code}`;
                return (
                  <div
                    key={cls.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-lg font-semibold text-slate-900">{cls.title}</h3>
                          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            {cls.subject} · {cls.grade} · {cls.scheduleDay} · {cls.scheduleTime} (
                            {cls.durationMinutes}m)
                          </p>
                        </div>
                        {cls.isLive && (
                          <span className="text-xs font-semibold text-[#0f766e] whitespace-nowrap shrink-0">
                            {t.teacher.liveNow}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
                        <span className="font-mono text-sm font-semibold text-slate-900 tracking-wider tabular-nums">
                          {cls.code}
                        </span>
                        <span className="tabular-nums">
                          {cls.studentIds.length} {t.teacher.enrolled}
                        </span>
                        {cls.locked && (
                          <span className="text-rose-700 font-medium">{t.teacher.locked}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleStartLive(cls)}
                        className="flex-1 min-w-[130px] min-h-[44px] px-4 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <Video className="w-4 h-4" aria-hidden="true" />
                        <span>{cls.isLive ? t.teacher.rejoinLive : t.teacher.startLive}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopy(`code-${cls.id}`, cls.code)}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {copiedKey === `code-${cls.id}` ? (
                          <Check className="w-3.5 h-3.5 text-[#0f766e]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {copiedKey === `code-${cls.id}` ? t.teacher.copied : t.teacher.copyCode}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopy(`link-${cls.id}`, inviteLink)}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap"
                      >
                        {copiedKey === `link-${cls.id}` ? t.teacher.copied : t.teacher.copyLink}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleLock(cls)}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
                        aria-label={cls.locked ? t.teacher.unlock : t.teacher.lock}
                      >
                        {cls.locked ? (
                          <Unlock className="w-3.5 h-3.5" />
                        ) : (
                          <Lock className="w-3.5 h-3.5" />
                        )}
                        <span>{cls.locked ? t.teacher.unlock : t.teacher.lock}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === 'requests' && (
        <section className="space-y-4">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t.teacher.pendingRequests}
          </h1>
          {pendingRequests.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
              {t.teacher.noRequests}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
              {pendingRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{req.studentName}</div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {req.classTitle} · {req.studentContact} ·{' '}
                      {new Date(req.requestedAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRequestDecision(req.id, 'approved')}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-xs font-semibold whitespace-nowrap"
                    >
                      {t.teacher.approve}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequestDecision(req.id, 'rejected')}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap"
                    >
                      {t.teacher.reject}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'attendance' && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {t.teacher.attendanceTitle}
            </h1>
            {attendance.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium flex items-center gap-2 whitespace-nowrap"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>{t.teacher.exportCsv}</span>
              </button>
            )}
          </div>

          {attendance.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
              {t.teacher.noAttendance}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[540px]">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{lang === 'hi' ? 'छात्र' : 'Student'}</th>
                    <th className="py-3 px-4">{lang === 'hi' ? 'कक्षा' : 'Class'}</th>
                    <th className="py-3 px-4">{lang === 'hi' ? 'प्रवेश समय' : 'Joined'}</th>
                    <th className="py-3 px-4">{lang === 'hi' ? 'अवधि' : 'Duration'}</th>
                    <th className="py-3 px-4">{lang === 'hi' ? 'स्थिति' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {attendance.map((a) => (
                    <tr key={a.id}>
                      <td className="py-3 px-4 font-medium text-slate-900">{a.studentName}</td>
                      <td className="py-3 px-4 text-slate-600">{a.classTitle}</td>
                      <td className="py-3 px-4 text-slate-600 tabular-nums">
                        {new Date(a.joinedAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-slate-600 tabular-nums">
                        {a.leftAt ? `${a.durationMinutes} min` : lang === 'hi' ? 'कक्षा में' : 'In class'}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-700 capitalize">{a.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {classes.length > 0 && (
            <form
              onSubmit={handleSaveMark}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
            >
              <h2 className="text-base font-semibold text-slate-900">{t.teacher.addMark}</h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <select
                  value={markClassId}
                  onChange={(e) => setMarkClassId(e.target.value)}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
                <select
                  value={markStudentId}
                  onChange={(e) => setMarkStudentId(e.target.value)}
                  required
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  {classStudents.length === 0 ? (
                    <option value="">{lang === 'hi' ? 'कोई छात्र नहीं' : 'No enrolled students'}</option>
                  ) : (
                    classStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))
                  )}
                </select>
                <input
                  required
                  value={markTitle}
                  onChange={(e) => setMarkTitle(e.target.value)}
                  placeholder={t.teacher.markTitlePlaceholder}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                />
                <div className="flex gap-2">
                  <input
                    required
                    type="number"
                    min={0}
                    value={markScore}
                    onChange={(e) => setMarkScore(e.target.value)}
                    placeholder={t.teacher.score}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums"
                  />
                  <input
                    required
                    type="number"
                    min={1}
                    value={markMax}
                    onChange={(e) => setMarkMax(e.target.value)}
                    placeholder={t.teacher.maxScore}
                    className="w-20 min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!markStudentId}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {t.teacher.saveMark}
                </button>
              </div>
              {markNotice && <p className="text-sm text-[#0f766e] font-medium">{markNotice}</p>}
            </form>
          )}
        </section>
      )}
    </div>
  );
}
