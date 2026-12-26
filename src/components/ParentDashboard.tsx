import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '../api.ts';
import { getCopy } from '../i18n.ts';
import type {
  AttendanceRecord,
  FeeRecord,
  Language,
  MarkRecord,
  User,
} from '../types.ts';

interface ParentDashboardProps {
  lang: Language;
  activeTab: string;
}

export function ParentDashboard({ lang, activeTab }: ParentDashboardProps) {
  const t = getCopy(lang);
  const [children, setChildren] = useState<User[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [marks, setMarks] = useState<MarkRecord[]>([]);
  const [fees, setFees] = useState<FeeRecord[]>([]);
  const [linkCode, setLinkCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Complaint form
  const [category, setCategory] = useState<'safety' | 'teacher' | 'technical' | 'billing' | 'other'>(
    'safety'
  );
  const [description, setDescription] = useState('');

  const loadData = useCallback(async () => {
    try {
      const res = await api.getParentOverview();
      setChildren(res.children);
      setAttendance(res.attendance);
      setMarks(res.marks);
      setFees(res.fees);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleLinkChild(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.linkChild(linkCode.trim().toUpperCase());
      setLinkCode('');
      setNotice(lang === 'hi' ? 'छात्र खाता जुड़ गया।' : 'Student account linked.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to link student.');
    }
  }

  async function handleToggleConsent(student: User, granted: boolean) {
    setError(null);
    try {
      const res = await api.setParentConsent(student.id, granted);
      setChildren((prev) => prev.map((c) => (c.id === student.id ? res.student : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update consent.');
    }
  }

  async function handleSubmitComplaint(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.submitComplaint({ category, description });
      setDescription('');
      setNotice(t.parent.reportSent);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    }
  }

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        {lang === 'hi' ? 'लोड हो रहा है...' : 'Loading overview...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t.parent.title}</h1>
      </div>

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

      {activeTab === 'overview' && (
        <div className="space-y-6">
          <form
            onSubmit={handleLinkChild}
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row gap-3"
          >
            <input
              required
              value={linkCode}
              onChange={(e) => setLinkCode(e.target.value.toUpperCase().slice(0, 6))}
              placeholder={t.parent.linkCodePlaceholder}
              className="flex-1 min-h-[46px] px-3.5 rounded-xl border border-slate-300 font-mono text-sm tracking-widest uppercase tabular-nums focus:outline-none focus:border-[#0f766e]"
            />
            <button
              type="submit"
              className="min-h-[46px] px-5 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold whitespace-nowrap shrink-0"
            >
              {t.parent.linkBtn}
            </button>
          </form>

          {children.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
              {t.parent.noChildren}
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid md:grid-cols-2 gap-4">
                {children.map((child) => (
                  <div
                    key={child.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-semibold text-slate-900">{child.name}</h3>
                        <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                          {child.contact} · {child.isMinor ? 'Under 18' : '18+'}
                        </p>
                      </div>
                      <ShieldCheck
                        className={`w-5 h-5 ${
                          child.parentConsentGranted ? 'text-[#0f766e]' : 'text-amber-600'
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs font-medium text-slate-700">
                        {t.parent.consentTitle}:{' '}
                        <strong>
                          {child.parentConsentGranted
                            ? t.parent.consentGranted
                            : t.parent.consentMissing}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleToggleConsent(child, !child.parentConsentGranted)}
                        className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                          child.parentConsentGranted
                            ? 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                            : 'bg-[#0f766e] text-white hover:bg-[#115e59]'
                        }`}
                      >
                        {child.parentConsentGranted
                          ? t.parent.revokeConsent
                          : t.parent.grantConsent}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid lg:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    {t.parent.attendanceTitle}
                  </h2>
                  {attendance.length === 0 ? (
                    <p className="text-xs text-slate-500">{t.teacher.noAttendance}</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {attendance.slice(0, 8).map((a) => (
                        <div key={a.id} className="py-2.5 flex justify-between gap-2 text-xs">
                          <div>
                            <div className="font-medium text-slate-900">{a.classTitle}</div>
                            <div className="text-slate-500 tabular-nums">
                              {new Date(a.joinedAt).toLocaleDateString()} · {a.durationMinutes}m
                            </div>
                          </div>
                          <span className="font-semibold text-slate-700 capitalize">{a.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">{t.parent.marksTitle}</h2>
                  {marks.length === 0 ? (
                    <p className="text-xs text-slate-500">{t.student.noMarks}</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {marks.map((m) => (
                        <div key={m.id} className="py-2.5 flex justify-between gap-2 text-xs">
                          <div>
                            <div className="font-medium text-slate-900">{m.title}</div>
                            <div className="text-slate-500">{m.classTitle}</div>
                          </div>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {m.score}/{m.maxScore}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">{t.parent.feesTitle}</h2>
                  {fees.length === 0 ? (
                    <p className="text-xs text-slate-500">{t.parent.noFees}</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {fees.map((f) => (
                        <div key={f.id} className="py-2.5 flex justify-between gap-2 text-xs">
                          <div>
                            <div className="font-medium text-slate-900">{f.term}</div>
                            <div className="text-slate-500 tabular-nums">₹{f.amountInr}</div>
                          </div>
                          <span
                            className={`font-semibold capitalize ${
                              f.status === 'paid'
                                ? 'text-[#0f766e]'
                                : f.status === 'overdue'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {f.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'complaints' && (
        <form
          onSubmit={handleSubmitComplaint}
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4 max-w-xl"
        >
          <h2 className="text-base font-semibold text-slate-900">{t.parent.complaintTitle}</h2>
          <div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
            >
              <option value="safety">Safety</option>
              <option value="teacher">Teacher Conduct</option>
              <option value="technical">Technical Issue</option>
              <option value="billing">Fees / Billing</option>
              <option value="other">Other</option>
            </select>
          </div>
          <textarea
            required
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t.parent.complaintPlaceholder}
            className="w-full p-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#0f766e]"
          />
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold"
          >
            {t.parent.submitComplaint}
          </button>
        </form>
      )}
    </div>
  );
}
