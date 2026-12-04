import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { forgotPassword, verifyResetCode, resetPassword } from '../api/axiosConfig';
import { isValidEmail, getPasswordChecks } from '../utils/authValidation';
import ThemeToggle from '../components/ThemeToggle';
import {
  Mic,
  Mail,
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  ShieldCheck,
  Terminal,
} from 'lucide-react';

export default function ForgotPassword() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [deliveryMode, setDeliveryMode] = useState('dev-console');
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const pwChecks = getPasswordChecks(newPassword, email);

  const handleRequestCode = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      setError('Please enter a valid email address');
      return;
    }

    setLoading(true);
    try {
      const res = await forgotPassword(normalizedEmail);
      setEmail(normalizedEmail);
      setDeliveryMode(res.data.deliveryMode || 'dev-console');
      setInfo(res.data.message);
      setCooldown(60);
      setStep(2);
    } catch (err) {
      setError(err.response?.data?.detail || 'Unable to process password reset request');
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (cooldown > 0 || loading) return;
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await forgotPassword(email);
      setDeliveryMode(res.data.deliveryMode || 'dev-console');
      setInfo('A new 6-digit verification code has been issued.');
      setCooldown(60);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to resend verification code');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const cleanedCode = code.replace(/\D/g, '').slice(0, 6);
    if (cleanedCode.length !== 6) {
      setError('Enter the 6-digit verification code');
      return;
    }

    setLoading(true);
    try {
      const res = await verifyResetCode(email, cleanedCode);
      setResetToken(res.data.resetToken);
      setStep(3);
    } catch (err) {
      setError(err.response?.data?.detail || 'Invalid or expired verification code');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');

    if (!pwChecks.isValid) {
      setError(pwChecks.validationError || 'Please choose a stronger password');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      await resetPassword({
        email,
        resetToken,
        new_password: newPassword,
      });
      setStep(4);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to reset password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden bg-slate-50 dark:bg-dark-950 transition-colors">
      <div className="absolute top-4 right-4 z-20">
        <ThemeToggle />
      </div>

      <div className="absolute top-1/4 left-1/4 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-violet-500/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 translate-x-1/2 translate-y-1/2 w-96 h-96 bg-sky-500/15 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md relative z-10 space-y-6">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-violet-600 via-indigo-500 to-sky-500 p-0.5 shadow-lg shadow-violet-500/20">
            <div className="w-full h-full bg-white dark:bg-dark-900 rounded-[14px] flex items-center justify-center">
              <Mic size={32} className="text-violet-600 dark:text-primary-400" />
            </div>
          </div>

          <div>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              VocalClone <span className="gradient-text">AI</span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
              Account Recovery &amp; Secure Password Reset
            </p>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-7 sm:p-8 shadow-2xl space-y-5">
          {step < 4 && (
            <div className="flex items-center justify-center gap-2 text-[10px] font-bold uppercase tracking-wider">
              {[
                { id: 1, label: '1. Email' },
                { id: 2, label: '2. Verify Code' },
                { id: 3, label: '3. New Password' },
              ].map((s) => (
                <span
                  key={s.id}
                  className={`px-2.5 py-1 rounded-full border transition-all ${
                    step === s.id
                      ? 'bg-violet-50 text-violet-700 border-violet-300 dark:bg-primary-500/20 dark:text-primary-300 dark:border-primary-500/40'
                      : step > s.id
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30'
                      : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-dark-900/60 dark:text-gray-500 dark:border-white/5'
                  }`}
                >
                  {s.label}
                </span>
              ))}
            </div>
          )}

          {error && (
            <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-3.5 rounded-xl text-xs flex items-center gap-2.5">
              <AlertCircle size={17} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {info && step === 2 && (
            <div className="bg-sky-50 dark:bg-cyan-500/10 border border-sky-200 dark:border-cyan-500/30 text-sky-800 dark:text-cyan-300 p-3.5 rounded-xl text-xs space-y-1.5">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldCheck size={16} className="shrink-0" />
                <span>{info}</span>
              </div>
              {deliveryMode !== 'smtp' && (
                <p className="text-[11px] text-slate-600 dark:text-gray-300 flex items-start gap-1.5 pt-1 border-t border-sky-200 dark:border-cyan-500/20">
                  <Terminal size={13} className="shrink-0 mt-0.5 text-sky-600 dark:text-cyan-400" />
                  <span>
                    Local dev mode (no SMTP configured): check the backend server terminal for your 6-digit verification code.
                  </span>
                </p>
              )}
            </div>
          )}

          {step === 1 && (
            <form onSubmit={handleRequestCode} className="space-y-4">
              <div className="text-center">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">Forgot Your Password?</h2>
                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                  Enter your registered email address and we will issue a 6-digit verification code valid for 15 minutes.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-gray-300 mb-1.5">
                  Registered Email Address
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" size={17} />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="e.g. ashupal@gla.ac.in"
                    required
                    className="w-full bg-white dark:bg-dark-900/80 border border-slate-300 dark:border-white/10 rounded-xl pl-10 pr-4 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500/40 transition-all"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-violet-600 via-indigo-600 to-sky-600 hover:from-violet-500 hover:to-sky-500 text-white py-3.5 rounded-xl font-bold text-sm shadow-lg shadow-violet-500/25 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="animate-spin" size={18} /> Sending Code...
                  </>
                ) : (
                  <>
                    <KeyRound size={18} /> Send Verification Code
                  </>
                )}
              </button>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={handleVerifyCode} className="space-y-4">
              <div className="text-center">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">Enter Verification Code</h2>
                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                  Enter the 6-digit code issued for <strong className="text-slate-900 dark:text-white">{email}</strong>
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-gray-300 mb-1.5">
                  6-Digit Verification Code
                </label>
                <div className="relative">
                  <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" size={17} />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    required
                    className="w-full bg-white dark:bg-dark-900/80 border border-slate-300 dark:border-white/10 rounded-xl pl-10 pr-4 py-3 text-center text-lg font-mono tracking-[0.45em] text-slate-900 dark:text-white placeholder-slate-300 dark:placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-violet-500/40 transition-all"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || code.length !== 6}
                className="w-full bg-gradient-to-r from-violet-600 via-indigo-600 to-sky-600 hover:from-violet-500 hover:to-sky-500 text-white py-3.5 rounded-xl font-bold text-sm shadow-lg shadow-violet-500/25 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="animate-spin" size={18} /> Verifying...
                  </>
                ) : (
                  <>
                    <ShieldCheck size={18} /> Verify Code
                  </>
                )}
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStep(1);
                    setCode('');
                    setError('');
                  }}
                  className="text-slate-500 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white transition-colors"
                >
                  Change email
                </button>
                <button
                  type="button"
                  disabled={cooldown > 0 || loading}
                  onClick={handleResendCode}
                  className="text-violet-600 dark:text-primary-400 font-semibold disabled:text-slate-400"
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend Code'}
                </button>
              </div>
            </form>
          )}

          {step === 3 && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div className="text-center">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">Create New Password</h2>
                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                  All active sessions will be signed out once your password is updated.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-gray-300 mb-1.5">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" size={17} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 chars, A-Z, a-z, 0-9"
                    required
                    className="w-full bg-white dark:bg-dark-900/80 border border-slate-300 dark:border-white/10 rounded-xl pl-10 pr-11 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500/40 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-gray-500 dark:hover:text-gray-300"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>

                {newPassword && (
                  <div className="mt-2.5 space-y-2">
                    <div className="flex justify-between items-center text-[10px]">
                      <span className="text-slate-500 dark:text-gray-400">Password Strength:</span>
                      <span className="font-bold text-slate-700 dark:text-gray-200">{pwChecks.label}</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-200 dark:bg-dark-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${pwChecks.color}`}
                        style={{ width: `${pwChecks.score}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[10px] text-slate-500 dark:text-gray-400">
                      <span className={pwChecks.minLength ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                        &#x2022; 8+ characters
                      </span>
                      <span className={pwChecks.hasUpper ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                        &#x2022; Uppercase (A-Z)
                      </span>
                      <span className={pwChecks.hasLower ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                        &#x2022; Lowercase (a-z)
                      </span>
                      <span className={pwChecks.hasNumber ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                        &#x2022; Number (0-9)
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-gray-300 mb-1.5">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" size={17} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat your new password"
                    required
                    className="w-full bg-white dark:bg-dark-900/80 border border-slate-300 dark:border-white/10 rounded-xl pl-10 pr-4 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500/40 transition-all"
                  />
                </div>
                {confirmPassword && newPassword !== confirmPassword && (
                  <span className="text-[11px] text-red-600 dark:text-red-400 mt-1 block">
                    Passwords do not match yet
                  </span>
                )}
              </div>

              <button
                type="submit"
                disabled={loading || !pwChecks.isValid || newPassword !== confirmPassword}
                className="w-full bg-gradient-to-r from-violet-600 via-indigo-600 to-sky-600 hover:from-violet-500 hover:to-sky-500 text-white py-3.5 rounded-xl font-bold text-sm shadow-lg shadow-violet-500/25 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="animate-spin" size={18} /> Updating Password...
                  </>
                ) : (
                  <>
                    <ShieldCheck size={18} /> Reset Password
                  </>
                )}
              </button>
            </form>
          )}

          {step === 4 && (
            <div className="text-center space-y-4 py-2">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <CheckCircle2 size={28} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">Password Reset Complete</h2>
                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                  Your password has been updated and previous sessions have been revoked. You can now sign in safely.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="w-full bg-gradient-to-r from-violet-600 via-indigo-600 to-sky-600 hover:from-violet-500 hover:to-sky-500 text-white py-3.5 rounded-xl font-bold text-sm shadow-lg shadow-violet-500/25 transition-all"
              >
                Return to Sign In
              </button>
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 dark:border-white/10 text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-violet-600 dark:text-gray-400 dark:hover:text-primary-300 font-semibold transition-colors"
            >
              <ArrowLeft size={14} /> Back to Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
