import { useCallback, useEffect, useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { api } from '../api.ts';
import { getCopy } from '../i18n.ts';
import type { Complaint, Language, User } from '../types.ts';

interface AdminDashboardProps {
  lang: Language;
  activeTab: string;
}

export function AdminDashboard({ lang, activeTab }: AdminDashboardProps) {
  const t = getCopy(lang);
  const [users, setUsers] = useState<User[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Fee update form
  const [feeStudentId, setFeeStudentId] = useState('');
  const [feeTerm, setFeeTerm] = useState('Term 1 2026');
  const [feeAmount, setFeeAmount] = useState('1500');
  const [feeStatus, setFeeStatus] = useState<'paid' | 'due' | 'overdue'>('paid');

  const loadData = useCallback(async () => {
    try {
      const [usrRes, cmpRes] = await Promise.all([api.adminGetUsers(), api.getComplaints()]);
      setUsers(usrRes.users);
      setComplaints(cmpRes.complaints);
      const firstStudent = usrRes.users.find((u) => u.role === 'student');
      if (!feeStudentId && firstStudent) setFeeStudentId(firstStudent.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin data.');
    } finally {
      setLoading(false);
    }
  }, [feeStudentId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleVerifyTeacher(userId: string, status: 'verified' | 'rejected') {
    setError(null);
    try {
      const res = await api.adminVerifyTeacher(userId, status);
      setUsers((prev) => prev.map((u) => (u.id === userId ? res.user : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update teacher.');
    }
  }

  async function handleToggleActive(target: User) {
    setError(null);
    try {
      const res = await api.adminSetUserActive(target.id, !target.active);
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user status.');
    }
  }

  async function handleResolveComplaint(c: Complaint) {
    setError(null);
    try {
      const nextStatus = c.status === 'open' ? 'resolved' : 'open';
      const note = resolutionNotes[c.id] || c.resolutionNote || '';
      const res = await api.adminResolveComplaint(c.id, nextStatus, note);
      setComplaints((prev) => prev.map((item) => (item.id === c.id ? res.complaint : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update complaint.');
    }
  }

  async function handleSaveFee(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.adminAddFee({
        studentId: feeStudentId,
        term: feeTerm,
        amountInr: Number(feeAmount) || 0,
        status: feeStatus,
      });
      setNotice(lang === 'hi' ? 'फीस रिकॉर्ड सहेजा गया।' : 'Fee record saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save fee.');
    }
  }

  const pendingTeachers = users.filter(
    (u) => u.role === 'teacher' && u.verificationStatus === 'pending'
  );
  const students = users.filter((u) => u.role === 'student');

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        {lang === 'hi' ? 'लोड हो रहा है...' : 'Loading admin console...'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t.admin.title}</h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            {users.length} {t.nav.users.toLowerCase()} · {pendingTeachers.length}{' '}
            {lang === 'hi' ? 'लंबित शिक्षक' : 'pending teachers'} ·{' '}
            {complaints.filter((c) => c.status === 'open').length}{' '}
            {lang === 'hi' ? 'खुली शिकायतें' : 'open complaints'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
        >
          {lang === 'hi' ? 'रिफ्रेश' : 'Refresh'}
        </button>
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

      {activeTab === 'users' && (
        <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">{t.admin.verifyTeachers}</h2>
            {pendingTeachers.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 text-sm text-slate-500">
                {t.admin.noPendingTeachers}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
                {pendingTeachers.map((teacher) => (
                  <div
                    key={teacher.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 text-sm">{teacher.name}</div>
                      <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {teacher.contact} · {new Date(teacher.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleVerifyTeacher(teacher.id, 'verified')}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-xs font-semibold whitespace-nowrap"
                      >
                        {t.admin.verifyBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerifyTeacher(teacher.id, 'rejected')}
                        className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap"
                      >
                        {t.admin.rejectBtn}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">{t.admin.allUsers}</h2>
            <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[540px]">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">{lang === 'hi' ? 'नाम' : 'Name'}</th>
                    <th className="py-3 px-4">{lang === 'hi' ? 'संपर्क' : 'Contact'}</th>
                    <th className="py-3 px-4">{lang === 'hi' ? 'भूमिका' : 'Role'}</th>
                    <th className="py-3 px-4">{lang === 'hi' ? 'सत्यापन' : 'Status'}</th>
                    <th className="py-3 px-4 text-right">{lang === 'hi' ? 'कार्रवाई' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-4 font-medium text-slate-900">{u.name}</td>
                      <td className="py-3 px-4 text-slate-600 tabular-nums">{u.contact}</td>
                      <td className="py-3 px-4 text-slate-700 capitalize">{t.roles[u.role]}</td>
                      <td className="py-3 px-4 text-slate-600 capitalize">
                        {!u.active ? 'Suspended' : u.verificationStatus}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {u.role !== 'admin' && (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            {u.active ? t.admin.suspend : t.admin.activate}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {students.length > 0 && (
            <form
              onSubmit={handleSaveFee}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
            >
              <h2 className="text-base font-semibold text-slate-900">{t.admin.addFeeTitle}</h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <select
                  value={feeStudentId}
                  onChange={(e) => setFeeStudentId(e.target.value)}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={feeTerm}
                  onChange={(e) => setFeeTerm(e.target.value)}
                  placeholder={t.admin.feeTerm}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                />
                <input
                  required
                  type="number"
                  min={0}
                  value={feeAmount}
                  onChange={(e) => setFeeAmount(e.target.value)}
                  placeholder={t.admin.feeAmount}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums"
                />
                <select
                  value={feeStatus}
                  onChange={(e) => setFeeStatus(e.target.value as typeof feeStatus)}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="paid">Paid</option>
                  <option value="due">Due</option>
                  <option value="overdue">Overdue</option>
                </select>
                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold"
                >
                  {t.admin.saveFee}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {activeTab === 'complaints' && (
        <section className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900">{t.admin.complaintsTitle}</h2>
          {complaints.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
              {t.admin.noComplaints}
            </div>
          ) : (
            <div className="space-y-3">
              {complaints.map((c) => (
                <div
                  key={c.id}
                  className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 capitalize">
                        {c.category} · {c.submittedByName} ({t.roles[c.submittedByRole]})
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {new Date(c.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold capitalize ${
                        c.status === 'resolved' ? 'text-[#0f766e]' : 'text-amber-700'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700">{c.description}</p>
                  <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100">
                    <input
                      value={resolutionNotes[c.id] ?? c.resolutionNote ?? ''}
                      onChange={(e) =>
                        setResolutionNotes((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      placeholder={t.admin.resolutionPlaceholder}
                      className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleResolveComplaint(c)}
                      className="min-h-[40px] px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      {c.status === 'open' ? t.admin.resolve : t.admin.reopen}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'safety' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 max-w-2xl">
          <div className="flex items-center gap-2 text-slate-900 font-semibold">
            <ShieldCheck className="w-5 h-5 text-[#0f766e]" aria-hidden="true" />
            <span>{t.admin.safetyTitle}</span>
          </div>
          <ul className="space-y-3 text-sm text-slate-700">
            {t.auth.safetyPoints.map((pt) => (
              <li key={pt} className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#0f766e] mt-0.5 shrink-0" aria-hidden="true" />
                <span>{pt}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
