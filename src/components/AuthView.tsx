import { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Eye, EyeOff } from 'lucide-react';
import { api, setAuthToken } from '../api.ts';
import { getCopy } from '../i18n.ts';
import type { Language, Role, User } from '../types.ts';

interface AuthViewProps {
  lang: Language;
  onLanguageChange: (lang: Language) => void;
  onAuthenticated: (user: User, token: string) => void;
  onOpenSetupGuide: () => void;
}

type ScreenMode = 'home' | 'login' | 'create';
type AuthMethod = 'password' | 'otp';

export function AuthView({
  lang,
  onLanguageChange,
  onAuthenticated,
  onOpenSetupGuide,
}: AuthViewProps) {
  const t = getCopy(lang);
  const [screen, setScreen] = useState<ScreenMode>('home');
  const [method, setMethod] = useState<AuthMethod>('password');
  const [otpStep, setOtpStep] = useState<'contact' | 'verify'>('contact');

  const [contact, setContact] = useState('');
  const [normalizedContact, setNormalizedContact] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('student');
  const [isMinor, setIsMinor] = useState(false);
  const [hasAdmin, setHasAdmin] = useState(true);

  const [isExistingUser, setIsExistingUser] = useState(false);
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [otp, setOtp] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .bootstrapStatus()
      .then((res) => setHasAdmin(res.hasAdmin))
      .catch(() => {});
  }, []);

  function resetFeedback() {
    setError(null);
    setOtpStep('contact');
    setOtp('');
    setPreviewOtp(null);
    setShowPassword(false);
  }

  function openScreen(next: ScreenMode) {
    resetFeedback();
    setScreen(next);
  }

  function switchMethod(next: AuthMethod) {
    resetFeedback();
    setMethod(next);
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.loginWithPassword({ contact, password });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to log in.');
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError(t.auth.passwordMismatch);
      return;
    }
    setLoading(true);
    try {
      const res = await api.registerWithPassword({
        contact,
        password,
        name,
        role,
        isMinor: role === 'student' ? isMinor : false,
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.requestOtp(contact);
      setNormalizedContact(res.contact);
      setIsExistingUser(res.isExistingUser);
      setPreviewOtp(res.previewOtp ?? null);
      if (res.existingRole) setRole(res.existingRole);
      setOtpStep('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.verifyOtp({
        contact: normalizedContact,
        otp,
        name: isExistingUser ? undefined : name,
        role: isExistingUser ? undefined : role,
        isMinor: isExistingUser ? undefined : isMinor,
        password: !isExistingUser && password ? password : undefined,
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid OTP.');
    } finally {
      setLoading(false);
    }
  }

  const availableRoles: Role[] = hasAdmin
    ? ['student', 'teacher', 'parent']
    : ['student', 'teacher', 'parent', 'admin'];

  const languageSwitch = (
    <div
      className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0"
      role="group"
      aria-label="Language"
    >
      <button
        type="button"
        onClick={() => onLanguageChange('en')}
        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[34px] ${
          lang === 'en' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => onLanguageChange('hi')}
        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[34px] ${
          lang === 'hi' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        हिन्दी
      </button>
    </div>
  );

  // First Home Page: ONLY Login, Create Account, Setup Guide, and Language Switch
  if (screen === 'home') {
    return (
      <div className="min-h-screen bg-[#f6f8fa] text-slate-900 flex flex-col">
        <header className="w-full border-b border-slate-200 bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              {t.brand}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onOpenSetupGuide}
                className="text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 min-h-[44px] flex items-center gap-1.5"
              >
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>{t.setupGuide}</span>
              </button>
              {languageSwitch}
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-center">
              {t.brand}
            </h1>

            <div className="space-y-3">
              <button
                type="button"
                onClick={() => openScreen('login')}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {t.auth.login}
              </button>
              <button
                type="button"
                onClick={() => openScreen('create')}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {t.auth.createAccount}
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f8fa] text-slate-900 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => openScreen('home')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            {t.brand}
          </button>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenSetupGuide}
              className="text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 min-h-[44px] flex items-center gap-1.5"
            >
              <BookOpen className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">{t.setupGuide}</span>
            </button>
            {languageSwitch}
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => openScreen('home')}
              className="min-h-[40px] flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>{t.auth.back}</span>
            </button>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => switchMethod('password')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  method === 'password'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.auth.passwordTab}
              </button>
              <button
                type="button"
                onClick={() => switchMethod('otp')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  method === 'otp'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.auth.otpTab}
              </button>
            </div>
          </div>

          <h1 className="text-xl font-bold text-slate-900">
            {screen === 'login' ? t.auth.login : t.auth.createAccount}
          </h1>

          {/* LOGIN — PASSWORD */}
          {screen === 'login' && method === 'password' && (
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div>
                <label htmlFor="login-contact" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {t.auth.contactLabel}
                </label>
                <input
                  id="login-contact"
                  type="text"
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={t.auth.contactPlaceholder}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/30 focus:border-[#0f766e]"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {t.auth.passwordLabel}
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t.auth.passwordPlaceholder}
                    className="w-full min-h-[46px] pl-3.5 pr-11 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/30 focus:border-[#0f766e]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-800"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading || !contact.trim() || !password}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0f766e] hover:bg-[#115e59] disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {loading ? t.auth.loggingIn : t.auth.login}
              </button>
            </form>
          )}

          {/* CREATE ACCOUNT — PASSWORD */}
          {screen === 'create' && method === 'password' && (
            <form onSubmit={handlePasswordRegister} className="space-y-4">
              <div>
                <label htmlFor="reg-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {t.auth.nameLabel}
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.auth.namePlaceholder}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/30 focus:border-[#0f766e]"
                />
              </div>

              <div>
                <label htmlFor="reg-contact" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {t.auth.contactLabel}
                </label>
                <input
                  id="reg-contact"
                  type="text"
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={t.auth.contactPlaceholder}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/30 focus:border-[#0f766e]"
                />
              </div>

              <div>
                <label htmlFor="reg-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {t.auth.passwordLabel}
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t.auth.passwordPlaceholder}
                    className="w-full min-h-[46px] pl-3.5 pr-11 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/30 focus:border-[#0f766e]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-800"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="reg-confirm" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {t.auth.confirmPasswordLabel}
                </label>
                <input
                  id="reg-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={t.auth.confirmPasswordPlaceholder}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/30 focus:border-[#0f766e]"
                />
              </div>

              <div>
                <div className="block text-sm font-medium text-slate-700 mb-1.5">
                  {t.auth.roleLabel}
                </div>
                <div className={`grid gap-2 ${availableRoles.length === 4 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                  {availableRoles.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRole(r)}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-sm font-medium transition-colors whitespace-nowrap ${
                        role === r
                          ? 'border-[#0f766e] bg-[#f0fdfa] text-[#0f766e]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {t.roles[r]}
                    </button>
                  ))}
                </div>
                {!hasAdmin && (
                  <p className="text-xs text-slate-500 mt-1.5">{t.auth.adminClaimHint}</p>
                )}
              </div>

              {role === 'student' && (
                <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isMinor}
                    onChange={(e) => setIsMinor(e.target.checked)}
                    className="mt-1 w-4 h-4 accent-[#0f766e]"
                  />
                  <span className="text-sm text-slate-700">
                    {t.auth.minorLabel}
                    <span className="block text-xs text-slate-500 mt-0.5">{t.auth.minorHint}</span>
                  </span>
                </label>
              )}

              {error && (
                <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading || !contact.trim() || !name.trim() || password.length < 6}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0f766e] hover:bg-[#115e59] disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {loading ? t.auth.creatingAccount : t.auth.createAccount}
              </button>
            </form>
          )}

          {/* OTP FLOW (for both Login & Create Account) */}
          {method === 'otp' && otpStep === 'contact' && (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label htmlFor="otp-contact" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {t.auth.contactLabel}
                </label>
                <input
                  id="otp-contact"
                  type="text"
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={t.auth.contactPlaceholder}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/30 focus:border-[#0f766e]"
                />
              </div>

              {error && (
                <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading || !contact.trim()}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0f766e] hover:bg-[#115e59] disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {loading ? t.auth.sending : t.auth.sendOtp}
              </button>
            </form>
          )}

          {method === 'otp' && otpStep === 'verify' && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <p className="text-sm text-slate-600 tabular-nums">
                {isExistingUser ? t.auth.existingAccount : t.auth.newAccount}
                <span className="block text-xs text-slate-500 mt-0.5">{normalizedContact}</span>
              </p>

              {previewOtp && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
                  <div className="text-xs font-medium text-amber-800">{t.auth.otpPreviewTitle}</div>
                  <div className="mt-1 flex items-center justify-between gap-3">
                    <span className="font-mono text-lg font-semibold tracking-widest tabular-nums">
                      {previewOtp}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOtp(previewOtp)}
                      className="text-xs font-semibold text-[#0f766e] hover:underline whitespace-nowrap shrink-0"
                    >
                      {lang === 'hi' ? 'ऑटो-भरें' : 'Fill code'}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="otp-code" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {t.auth.otpLabel}
                </label>
                <input
                  id="otp-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 font-mono text-base tracking-[0.25em] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0f766e]/30 focus:border-[#0f766e]"
                />
              </div>

              {!isExistingUser && (
                <>
                  <div>
                    <label htmlFor="otp-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                      {t.auth.nameLabel}
                    </label>
                    <input
                      id="otp-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t.auth.namePlaceholder}
                      className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/30 focus:border-[#0f766e]"
                    />
                  </div>

                  <div>
                    <label htmlFor="otp-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                      {t.auth.optionalPasswordLabel}
                    </label>
                    <input
                      id="otp-password"
                      type="password"
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t.auth.passwordPlaceholder}
                      className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/30 focus:border-[#0f766e]"
                    />
                  </div>

                  <div>
                    <div className="block text-sm font-medium text-slate-700 mb-1.5">
                      {t.auth.roleLabel}
                    </div>
                    <div className={`grid gap-2 ${availableRoles.length === 4 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                      {availableRoles.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setRole(r)}
                          className={`min-h-[44px] px-3 py-2 rounded-xl border text-sm font-medium transition-colors whitespace-nowrap ${
                            role === r
                              ? 'border-[#0f766e] bg-[#f0fdfa] text-[#0f766e]'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {t.roles[r]}
                        </button>
                      ))}
                    </div>
                    {!hasAdmin && (
                      <p className="text-xs text-slate-500 mt-1.5">{t.auth.adminClaimHint}</p>
                    )}
                  </div>

                  {role === 'student' && (
                    <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isMinor}
                        onChange={(e) => setIsMinor(e.target.checked)}
                        className="mt-1 w-4 h-4 accent-[#0f766e]"
                      />
                      <span className="text-sm text-slate-700">
                        {t.auth.minorLabel}
                        <span className="block text-xs text-slate-500 mt-0.5">{t.auth.minorHint}</span>
                      </span>
                    </label>
                  )}
                </>
              )}

              {error && (
                <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading || otp.length !== 6}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0f766e] hover:bg-[#115e59] disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {loading ? t.auth.verifying : t.auth.verifyAndSignIn}
              </button>

              <button
                type="button"
                onClick={() => {
                  setOtpStep('contact');
                  setOtp('');
                  setError(null);
                }}
                className="w-full min-h-[40px] text-sm font-medium text-slate-600 hover:text-slate-900"
              >
                {t.auth.changeContact}
              </button>
            </form>
          )}

          {/* Switch between Login and Create Account */}
          <div className="pt-3 border-t border-slate-100 text-center text-sm text-slate-600">
            {screen === 'login' ? (
              <>
                {t.auth.noAccountYet}{' '}
                <button
                  type="button"
                  onClick={() => openScreen('create')}
                  className="font-semibold text-[#0f766e] hover:underline"
                >
                  {t.auth.createAccount}
                </button>
              </>
            ) : (
              <>
                {t.auth.alreadyHaveAccount}{' '}
                <button
                  type="button"
                  onClick={() => openScreen('login')}
                  className="font-semibold text-[#0f766e] hover:underline"
                >
                  {t.auth.login}
                </button>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
