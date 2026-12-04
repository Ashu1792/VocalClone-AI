import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { isValidEmail } from '../utils/authValidation';
import ThemeToggle from '../components/ThemeToggle';
import {
  Mic,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  Sparkles,
  Zap,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [showDemoAccess, setShowDemoAccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { login } = useAuth();
  const navigate = useNavigate();

  const emailValid = email ? isValidEmail(email) : false;

  const handleKeyEvent = (e) => {
    if (e.getModifierState) {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      setError('Please enter a valid email address');
      return;
    }

    setLoading(true);
    try {
      await login(normalizedEmail, password);
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.detail || 'Invalid email or password. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickLogin = async (demoEmail, demoPw) => {
    setEmail(demoEmail);
    setPassword(demoPw);
    setLoading(true);
    setError('');
    try {
      await login(demoEmail, demoPw);
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.detail || 'Quick demo login failed. Please enter credentials manually.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden bg-[#f6f8fc] dark:bg-dark-950 transition-colors">
      {/* Top-Right Theme Toggle */}
      <div className="absolute top-4 right-4 z-20">
        <ThemeToggle />
      </div>

      {/* Ambient Lighting Orbs */}
      <div className="absolute top-1/4 left-1/4 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-sky-400/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 translate-x-1/2 translate-y-1/2 w-96 h-96 bg-indigo-400/15 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md relative z-10 space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-600 via-sky-500 to-teal-400 p-0.5 shadow-lg shadow-sky-500/20">
            <div className="w-full h-full bg-white dark:bg-dark-900 rounded-[14px] flex items-center justify-center">
              <Mic size={32} className="text-indigo-600 dark:text-primary-400 animate-pulse-subtle" />
            </div>
          </div>

          <div>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              VocalClone <span className="gradient-text">AI</span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
              GLA University Mini-Project &bull; Team VOCAL TECH (T-25)
            </p>
          </div>
        </div>

        {/* Card Form */}
        <div className="glass-panel rounded-2xl p-7 sm:p-8 shadow-2xl relative overflow-hidden">
          <div className="mb-6 text-center">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Sign In to Studio</h2>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
              Neural voice cloning &amp; few-shot speech synthesis engine
            </p>
          </div>

          {error && (
            <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-3.5 rounded-xl text-xs flex items-center gap-2.5 mb-5">
              <AlertCircle size={17} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-gray-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" size={17} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. ashupal@gla.ac.in"
                  required
                  autoComplete="email"
                  className="w-full bg-white dark:bg-dark-900/80 border border-slate-300 dark:border-white/10 rounded-xl pl-10 pr-20 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 transition-all"
                />
                {email && (
                  <span
                    className={`absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      emailValid
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30'
                        : 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-400 dark:border-amber-500/30'
                    }`}
                  >
                    {emailValid ? 'Valid' : 'Invalid'}
                  </span>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-gray-300">
                  Password
                </label>
                <Link
                  to="/forgot-password"
                  className="text-xs font-semibold text-violet-600 dark:text-primary-400 hover:underline transition-colors"
                >
                  Forgot Password?
                </Link>
              </div>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" size={17} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyUp={handleKeyEvent}
                  placeholder="Enter your password"
                  required
                  autoComplete="current-password"
                  className="w-full bg-white dark:bg-dark-900/80 border border-slate-300 dark:border-white/10 rounded-xl pl-10 pr-11 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-gray-500 dark:hover:text-gray-300 transition-colors"
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {capsLockOn && (
                <span className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 block font-medium">
                  Caps Lock is currently ON
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-r from-indigo-600 via-sky-600 to-teal-500 hover:from-indigo-500 hover:to-teal-400 text-white py-3.5 rounded-xl font-bold text-sm shadow-lg shadow-sky-500/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
            >
              {loading ? (
                <>
                  <Loader2 className="animate-spin" size={18} /> Authenticating...
                </>
              ) : (
                <>
                  <Sparkles size={18} /> Sign In 
                </>
              )}
            </button>
          </form>

          {/* Collapsible Evaluation Demo Accounts (real backend JWT + bcrypt auth) */}
          <div className="mt-6 pt-4 border-t border-slate-200 dark:border-white/10 space-y-2.5">
            <button
              type="button"
              onClick={() => setShowDemoAccess((v) => !v)}
              className="w-full text-[11px] font-semibold text-slate-500 hover:text-indigo-600 dark:text-gray-400 dark:hover:text-primary-300 uppercase tracking-wider text-center transition-colors"
            >
              {showDemoAccess ? 'Hide University Evaluation Accounts' : 'Show University Evaluation Accounts'}
            </button>

            {showDemoAccess && (
              <div className="grid grid-cols-2 gap-2 pt-1 animate-in fade-in">
                <button
                  type="button"
                  onClick={() => handleQuickLogin('student@gla.ac.in', 'Password@123')}
                  disabled={loading}
                  className="bg-slate-50 hover:bg-indigo-50 dark:bg-dark-850 dark:hover:bg-dark-750 border border-slate-200 dark:border-white/10 hover:border-indigo-400 dark:hover:border-primary-500/40 p-2.5 rounded-xl text-left transition-all"
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-primary-400">
                    <Zap size={13} /> GLA Student
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-gray-400">Standard Researcher</div>
                </button>

                <button
                  type="button"
                  onClick={() => handleQuickLogin('demo@vocalclone.ai', 'Demo@123')}
                  disabled={loading}
                  className="bg-slate-50 hover:bg-sky-50 dark:bg-dark-850 dark:hover:bg-dark-750 border border-slate-200 dark:border-white/10 hover:border-sky-400 dark:hover:border-cyan-500/40 p-2.5 rounded-xl text-left transition-all"
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-sky-600 dark:text-cyan-400">
                    <ShieldCheck size={13} /> Evaluator Demo
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-gray-400">Admin Panel Access</div>
                </button>
              </div>
            )}
          </div>

          <p className="text-center text-slate-500 dark:text-gray-400 text-xs mt-6">
            Don't have an account yet?{' '}
            <Link to="/register" className="text-violet-600 dark:text-primary-400 font-semibold underline underline-offset-2">
              Register here
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
