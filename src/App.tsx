import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  CheckSquare,
  ClipboardList,
  LogOut,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { setAuthToken } from './api.ts';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuthView } from './components/AuthView.tsx';
import { LiveClassroom } from './components/LiveClassroom.tsx';
import { ParentDashboard } from './components/ParentDashboard.tsx';
import { SetupGuideModal } from './components/SetupGuideModal.tsx';
import { StudentDashboard } from './components/StudentDashboard.tsx';
import { TeacherDashboard } from './components/TeacherDashboard.tsx';
import { getCopy } from './i18n.ts';
import type { ClassRecord, Language, Role, User } from './types.ts';

function defaultTabForRole(role: Role): string {
  switch (role) {
    case 'teacher':
      return 'classes';
    case 'student':
      return 'classes';
    case 'parent':
      return 'overview';
    case 'admin':
      return 'users';
  }
}

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = window.localStorage.getItem('gurukul_lang');
      return saved === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<string>('classes');
  const [liveClass, setLiveClass] = useState<ClassRecord | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  const initialJoinCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('join') || '').toUpperCase().slice(0, 6);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem('gurukul_lang', lang);
    } catch {
      // ignore storage restrictions
    }
  }, [lang]);

  const t = getCopy(lang);

  function handleAuthenticated(nextUser: User, token: string) {
    setAuthToken(token);
    setUser(nextUser);
    setActiveTab(defaultTabForRole(nextUser.role));
  }

  function handleSignOut() {
    setAuthToken(null);
    setLiveClass(null);
    setUser(null);
  }

  const navItems = useMemo(() => {
    if (!user) return [];
    if (user.role === 'teacher') {
      return [
        { id: 'classes', label: t.nav.classes, icon: CalendarDays },
        { id: 'requests', label: t.nav.requests, icon: CheckSquare },
        { id: 'attendance', label: t.nav.attendance, icon: ClipboardList },
      ];
    }
    if (user.role === 'student') {
      return [
        { id: 'classes', label: t.nav.classes, icon: CalendarDays },
        { id: 'attendance', label: t.nav.attendance, icon: ClipboardList },
        { id: 'safety', label: t.nav.safety, icon: ShieldCheck },
      ];
    }
    if (user.role === 'parent') {
      return [
        { id: 'overview', label: t.nav.overview, icon: Users },
        { id: 'complaints', label: t.nav.complaints, icon: AlertTriangle },
      ];
    }
    return [
      { id: 'users', label: t.nav.users, icon: Users },
      { id: 'complaints', label: t.nav.complaints, icon: AlertTriangle },
      { id: 'safety', label: t.nav.safety, icon: ShieldCheck },
    ];
  }, [user, t]);

  if (!user) {
    return (
      <>
        <AuthView
          lang={lang}
          onLanguageChange={setLang}
          onAuthenticated={handleAuthenticated}
          onOpenSetupGuide={() => setShowSetupGuide(true)}
        />
        {showSetupGuide && (
          <SetupGuideModal lang={lang} onClose={() => setShowSetupGuide(false)} />
        )}
      </>
    );
  }

  if (liveClass) {
    return (
      <LiveClassroom
        cls={liveClass}
        user={user}
        lang={lang}
        onExit={() => setLiveClass(null)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f8fa] text-slate-900 flex flex-col">
      {/* Desktop & Mobile Top Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-6">
          <div className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            {t.brand}
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  activeTab === item.id
                    ? 'border-[#0f766e] text-slate-900 font-semibold'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowSetupGuide(true)}
              className="whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:text-slate-900 flex items-center gap-1"
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.setupGuide}</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
              className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {lang === 'en' ? 'हिन्दी' : 'EN'}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[38px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t.signOut}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10">
        <div className="mb-5 text-xs text-slate-500">
          {user.name} · {t.roles[user.role]} · <span className="tabular-nums">{user.contact}</span>
        </div>

        {user.role === 'teacher' && (
          <TeacherDashboard
            user={user}
            lang={lang}
            activeTab={activeTab}
            onEnterLiveClass={setLiveClass}
          />
        )}
        {user.role === 'student' && (
          <StudentDashboard
            user={user}
            lang={lang}
            activeTab={activeTab}
            initialJoinCode={initialJoinCode}
            onEnterLiveClass={setLiveClass}
          />
        )}
        {user.role === 'parent' && <ParentDashboard lang={lang} activeTab={activeTab} />}
        {user.role === 'admin' && <AdminDashboard lang={lang} activeTab={activeTab} />}
      </main>

      {/* Mobile Bottom Thumb Navigation */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
        aria-label="Primary navigation"
      >
        <div
          className="grid items-center h-16"
          style={{ gridTemplateColumns: `repeat(${navItems.length + 1}, minmax(0, 1fr))` }}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  active ? 'text-[#0f766e]' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="truncate max-w-full px-1">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setShowSetupGuide(true)}
            className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500"
          >
            <BookOpen className="w-5 h-5" aria-hidden="true" />
            <span className="truncate max-w-full px-1">{lang === 'hi' ? 'गाइड' : 'Guide'}</span>
          </button>
        </div>
      </nav>

      {showSetupGuide && (
        <SetupGuideModal lang={lang} onClose={() => setShowSetupGuide(false)} />
      )}
    </div>
  );
}
