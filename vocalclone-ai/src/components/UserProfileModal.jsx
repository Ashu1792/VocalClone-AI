import { useState, useEffect } from 'react';
import { useAuth } from '../context/useAuth';
import {
  changePassword,
  getSessions,
  revokeSession,
  revokeOtherSessions,
  deleteMyAccount,
  getMySecurityEvents,
} from '../api/axiosConfig';
import {
  formatUtcDate,
  getInitials,
  getPasswordChecks,
} from '../utils/authValidation';
import {
  User,
  Mail,
  Lock,
  Key,
  ShieldCheck,
  Calendar,
  Mic,
  Music,
  CheckCircle2,
  AlertCircle,
  X,
  LogOut,
  Loader2,
  Edit2,
  Save,
  Building2,
  Monitor,
  Trash2,
  Clock,
  Eye,
  EyeOff,
  Activity,
} from 'lucide-react';

export default function UserProfileModal({ isOpen, onClose }) {
  const { user, stats, logout, refreshUser, updateUserProfile, syncSessionTokens, isAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState('profile');

  useEffect(() => {
    if (isOpen) {
      refreshUser();
    }
  }, [isOpen, refreshUser]);

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [nameInput, setNameInput] = useState(user?.name || '');
  const [orgInput, setOrgInput] = useState(user?.organization || 'GLA University');
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');


  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [revokeOthers, setRevokeOthers] = useState(true);
  const [showPw, setShowPw] = useState(false);
  const [pwLoading, setPwLoading] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  // Sessions, Security Activity & Danger Zone
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState('');
  const [securityEvents, setSecurityEvents] = useState([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [showDeleteBox, setShowDeleteBox] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    if (!isOpen || activeTab !== 'sessions') return undefined;
    let cancelled = false;

    const loadSessions = async () => {
      setSessionsLoading(true);
      setSessionsError('');
      try {
        const res = await getSessions();
        if (!cancelled) {
          setSessions(res.data || []);
        }
      } catch (err) {
        if (!cancelled) {
          setSessionsError(err.response?.data?.detail || 'Failed to load active sessions');
        }
      } finally {
        if (!cancelled) {
          setSessionsLoading(false);
        }
      }
    };

    loadSessions();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'activity') return undefined;
    let cancelled = false;

    const loadEvents = async () => {
      setEventsLoading(true);
      try {
        const res = await getMySecurityEvents(25);
        if (!cancelled) {
          setSecurityEvents(res.data || []);
        }
      } catch {
        if (!cancelled) setSecurityEvents([]);
      } finally {
        if (!cancelled) setEventsLoading(false);
      }
    };

    loadEvents();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab]);

  if (!isOpen || !user) return null;

  const pwChecks = getPasswordChecks(newPassword, user.email, user.name);

  const handleRevokeSession = async (sessionId) => {
    setSessionsError('');
    try {
      await revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      setSessionsError(err.response?.data?.detail || 'Failed to revoke session');
    }
  };

  const handleRevokeOtherSessions = async () => {
    setSessionsError('');
    try {
      await revokeOtherSessions();
      setSessions((prev) => prev.filter((s) => s.isCurrent));
    } catch (err) {
      setSessionsError(err.response?.data?.detail || 'Failed to revoke other sessions');
    }
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');
    if (nameInput.trim().length < 2) {
      setProfileError('Display name must be at least 2 characters');
      return;
    }
    setProfileLoading(true);
    try {
      await updateUserProfile({
        name: nameInput.trim(),
        organization: orgInput.trim() || 'GLA University',
      });
      setIsEditingProfile(false);
      setProfileSuccess('Profile updated successfully!');
      setTimeout(() => setProfileSuccess(''), 3000);
    } catch (err) {
      setProfileError(err.response?.data?.detail || 'Failed to update profile');
    } finally {
      setProfileLoading(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');

    if (!pwChecks.isValid) {
      setPwError(pwChecks.validationError || 'Please choose a stronger password');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New passwords do not match');
      return;
    }

    setPwLoading(true);
    try {
      const res = await changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        revoke_other_sessions: revokeOthers,
      });
      if (res.data?.token) {
        syncSessionTokens({
          token: res.data.token,
          refreshToken: res.data.refreshToken,
        });
      }
      setPwSuccess('Password changed successfully!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setPwSuccess(''), 3500);
    } catch (err) {
      setPwError(err.response?.data?.detail || 'Failed to change password. Check current password.');
    } finally {
      setPwLoading(false);
    }
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    setDeleteError('');
    if (!deletePassword) {
      setDeleteError('Please enter your password to confirm deletion');
      return;
    }
    setDeleteLoading(true);
    try {
      await deleteMyAccount(deletePassword);
      onClose();
      await logout();
    } catch (err) {
      setDeleteError(err.response?.data?.detail || 'Could not delete account');
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-white/10 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between bg-slate-50 dark:bg-dark-900/60 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-tr from-violet-600 to-sky-500 flex items-center justify-center text-white font-bold text-lg">
              {getInitials(user.name)}
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                {user.name}
                <span
                  className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                    isAdmin
                      ? 'bg-sky-100 text-sky-700 border-sky-200 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/30'
                      : 'bg-violet-100 text-violet-700 border-violet-200 dark:bg-primary-500/20 dark:text-primary-300 dark:border-primary-500/30'
                  }`}
                >
                  {isAdmin ? 'Admin' : 'Researcher'}
                </span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-gray-400">{user.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white dark:bg-dark-750 border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-dark-700 text-slate-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-200 dark:border-white/10 px-6 bg-slate-50/70 dark:bg-dark-900/40 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`py-3 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'profile'
                ? 'border-violet-600 text-violet-600 dark:border-primary-500 dark:text-primary-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-gray-400 dark:hover:text-gray-200'
            }`}
          >
            <User size={14} /> Overview
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('password')}
            className={`py-3 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'password'
                ? 'border-violet-600 text-violet-600 dark:border-primary-500 dark:text-primary-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-gray-400 dark:hover:text-gray-200'
            }`}
          >
            <Key size={14} /> Security
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sessions')}
            className={`py-3 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'sessions'
                ? 'border-violet-600 text-violet-600 dark:border-primary-500 dark:text-primary-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-gray-400 dark:hover:text-gray-200'
            }`}
          >
            <Monitor size={14} /> Sessions
            {stats?.activeSessionsCount ? (
              <span className="text-[10px] px-1.5 rounded-full bg-violet-100 text-violet-700 dark:bg-primary-500/20 dark:text-primary-300">
                {stats.activeSessionsCount}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('activity')}
            className={`py-3 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-all whitespace-nowrap ${
              activeTab === 'activity'
                ? 'border-violet-600 text-violet-600 dark:border-primary-500 dark:text-primary-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-gray-400 dark:hover:text-gray-200'
            }`}
          >
            <Activity size={14} /> Activity
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {profileSuccess && (
            <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs p-3 rounded-xl flex items-center gap-2">
              <CheckCircle2 size={16} /> {profileSuccess}
            </div>
          )}
          {profileError && (
            <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 text-xs p-3 rounded-xl flex items-center gap-2">
              <AlertCircle size={16} /> {profileError}
            </div>
          )}

          {activeTab === 'profile' && (
            <div className="space-y-5">
              <div className="bg-slate-50 dark:bg-dark-900/60 border border-slate-200 dark:border-white/5 rounded-xl p-4 space-y-3.5">
                {isEditingProfile ? (
                  <form onSubmit={handleUpdateProfile} className="space-y-3">
                    <div>
                      <label className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block mb-1">Display Name</label>
                      <input
                        type="text"
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        required
                        minLength={2}
                        className="w-full bg-white dark:bg-dark-800 border border-violet-300 dark:border-primary-500/50 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block mb-1">Organization / Dept</label>
                      <input
                        type="text"
                        value={orgInput}
                        onChange={(e) => setOrgInput(e.target.value)}
                        className="w-full bg-white dark:bg-dark-800 border border-slate-300 dark:border-white/10 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                      />
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={profileLoading}
                        className="bg-violet-600 hover:bg-violet-500 text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
                      >
                        {profileLoading ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                        Save Changes
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingProfile(false);
                          setProfileError('');
                        }}
                        className="bg-slate-200 hover:bg-slate-300 dark:bg-dark-700 dark:hover:bg-dark-600 text-slate-700 dark:text-gray-300 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex items-start justify-between">
                      <div>
                        <label className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block mb-0.5">Display Name</label>
                        <span className="text-slate-900 dark:text-white text-sm font-semibold">{user.name}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setNameInput(user.name || '');
                          setOrgInput(user.organization || 'GLA University');
                          setIsEditingProfile(true);
                        }}
                        className="text-xs text-violet-600 dark:text-primary-400 hover:underline flex items-center gap-1"
                      >
                        <Edit2 size={13} /> Edit
                      </button>
                    </div>

                    <div className="border-t border-slate-200 dark:border-white/5 pt-3">
                      <label className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block mb-1">Organization</label>
                      <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-gray-200">
                        <Building2 size={14} className="text-slate-400 dark:text-gray-500" />
                        <span>{user.organization || 'GLA University'}</span>
                      </div>
                    </div>
                  </>
                )}

                <div className="border-t border-slate-200 dark:border-white/5 pt-3">
                  <label className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block mb-1">Email Address</label>
                  <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-gray-200">
                    <Mail size={14} className="text-slate-400 dark:text-gray-500" />
                    <span>{user.email}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 border-t border-slate-200 dark:border-white/5 pt-3">
                  {user.created_at && (
                    <div>
                      <label className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block mb-1">Member Since</label>
                      <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-gray-300">
                        <Calendar size={13} className="text-slate-400 dark:text-gray-500" />
                        <span>{formatUtcDate(user.created_at, { dateStyle: 'medium' })}</span>
                      </div>
                    </div>
                  )}
                  {user.last_login && (
                    <div>
                      <label className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block mb-1">Last Login</label>
                      <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-gray-300">
                        <Clock size={13} className="text-slate-400 dark:text-gray-500" />
                        <span>{formatUtcDate(user.last_login, { dateStyle: 'medium' })}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-gray-300 mb-2.5">Studio Usage Metrics (SQLite)</h4>
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-slate-50 dark:bg-dark-900/60 border border-slate-200 dark:border-white/5 p-3.5 rounded-xl">
                    <div className="flex items-center gap-2 text-violet-600 dark:text-primary-400 mb-1">
                      <Mic size={16} />
                      <span className="text-xs font-medium">Cloned Voices</span>
                    </div>
                    <span className="text-2xl font-bold text-slate-900 dark:text-white">{stats?.profilesCount || 0}</span>
                  </div>

                  <div className="bg-slate-50 dark:bg-dark-900/60 border border-slate-200 dark:border-white/5 p-3.5 rounded-xl">
                    <div className="flex items-center gap-2 text-sky-600 dark:text-cyan-400 mb-1">
                      <Music size={16} />
                      <span className="text-xs font-medium">Generated Tracks</span>
                    </div>
                    <span className="text-2xl font-bold text-slate-900 dark:text-white">{stats?.generationsCount || 0}</span>
                  </div>
                </div>
              </div>

              <div className="bg-violet-50 dark:bg-primary-500/10 border border-violet-200 dark:border-primary-500/20 rounded-xl p-3.5 text-xs text-violet-800 dark:text-primary-300 flex items-start gap-2.5">
                <ShieldCheck size={18} className="shrink-0 text-violet-600 dark:text-primary-400 mt-0.5" />
                <div>
                  <strong className="text-slate-900 dark:text-white block mb-0.5">{stats?.accountStatus || 'Verified Studio Access'}</strong>
                  <span>{user.organization || 'GLA University'} &bull; Team VOCAL TECH (T-25)</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'password' && (
            <form onSubmit={handleChangePassword} className="space-y-4">
              {pwError && (
                <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 text-xs p-3 rounded-xl flex items-center gap-2">
                  <AlertCircle size={16} /> {pwError}
                </div>
              )}
              {pwSuccess && (
                <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs p-3 rounded-xl flex items-center gap-2">
                  <CheckCircle2 size={16} /> {pwSuccess}
                </div>
              )}

              <div>
                <label className="text-xs text-slate-700 dark:text-gray-300 font-medium block mb-1.5">Current Password</label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" />
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    placeholder="Enter current password"
                    className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl pl-9 pr-10 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(!showPw)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-gray-500 dark:hover:text-gray-300"
                  >
                    {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-700 dark:text-gray-300 font-medium block mb-1.5">
                  New Password (8+ chars, A-Z, a-z, 0-9)
                </label>
                <div className="relative">
                  <Key size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" />
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    minLength={8}
                    placeholder="Minimum 8 characters"
                    className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl pl-9 pr-4 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                  />
                </div>
                {newPassword && (
                  <div className="mt-2 space-y-1.5">
                    <div className="flex justify-between items-center text-[10px]">
                      <span className="text-slate-500 dark:text-gray-400">Strength:</span>
                      <span className="font-bold text-slate-700 dark:text-gray-200">{pwChecks.label}</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-200 dark:bg-dark-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${pwChecks.color}`}
                        style={{ width: `${pwChecks.score}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[10px] text-slate-500 dark:text-gray-400">
                      <span className={pwChecks.minLength ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>&#x2022; 8+ characters</span>
                      <span className={pwChecks.hasUpper ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>&#x2022; Uppercase (A-Z)</span>
                      <span className={pwChecks.hasLower ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>&#x2022; Lowercase (a-z)</span>
                      <span className={pwChecks.hasNumber ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>&#x2022; Number (0-9)</span>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs text-slate-700 dark:text-gray-300 font-medium block mb-1.5">Confirm New Password</label>
                <div className="relative">
                  <Key size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" />
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    placeholder="Repeat new password"
                    className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl pl-9 pr-4 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-gray-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={revokeOthers}
                  onChange={(e) => setRevokeOthers(e.target.checked)}
                  className="rounded border-slate-300 dark:border-white/20 accent-violet-600"
                />
                Sign out from all other active browser sessions
              </label>

              <button
                type="submit"
                disabled={pwLoading}
                className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white py-2.5 rounded-xl font-semibold text-xs shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
              >
                {pwLoading ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                Update Password
              </button>
            </form>
          )}

          {activeTab === 'sessions' && (
            <div className="space-y-5">
              {sessionsError && (
                <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 text-xs p-3 rounded-xl flex items-center gap-2">
                  <AlertCircle size={16} /> {sessionsError}
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-gray-300">Active Authenticated Sessions</h4>
                  {sessions.filter((s) => !s.isCurrent).length > 0 && (
                    <button
                      type="button"
                      onClick={handleRevokeOtherSessions}
                      className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10 px-2.5 py-1 rounded-lg transition-colors"
                    >
                      Sign Out Other Devices
                    </button>
                  )}
                </div>
                {sessionsLoading ? (
                  <div className="py-6 text-center text-slate-500 dark:text-gray-400 text-xs">
                    <Loader2 className="animate-spin mx-auto mb-2 text-violet-600 dark:text-primary-400" size={22} />
                    Loading sessions...
                  </div>
                ) : sessions.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-gray-500 bg-slate-50 dark:bg-dark-900/60 p-4 rounded-xl border border-slate-200 dark:border-white/5">
                    No active session records found.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {sessions.map((s) => (
                      <div
                        key={s.id}
                        className="bg-slate-50 dark:bg-dark-900/70 border border-slate-200 dark:border-white/10 rounded-xl p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white truncate max-w-[240px]">
                              {s.deviceInfo || 'Web Browser'}
                            </span>
                            {s.isCurrent && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30 font-bold">
                                Current
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-gray-400 mt-0.5">
                            IP: {s.ipAddress || 'local'} &bull; Active:{' '}
                            {s.lastUsedAt ? formatUtcDate(s.lastUsedAt) : 'Now'}
                          </p>
                        </div>
                        {!s.isCurrent && (
                          <button
                            type="button"
                            onClick={() => handleRevokeSession(s.id)}
                            className="text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 px-2.5 py-1.5 rounded-lg font-semibold shrink-0 transition-colors"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-red-200 dark:border-red-500/20 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-red-600 dark:text-red-400">Danger Zone</h4>
                    <p className="text-[11px] text-slate-500 dark:text-gray-400">
                      Permanently remove your account, voice profiles, and audio history.
                    </p>
                  </div>
                  {!showDeleteBox && (
                    <button
                      type="button"
                      onClick={() => setShowDeleteBox(true)}
                      className="text-xs font-semibold text-red-600 dark:text-red-400 hover:text-white hover:bg-red-600 border border-red-300 dark:border-red-500/30 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1"
                    >
                      <Trash2 size={13} /> Delete Account
                    </button>
                  )}
                </div>

                {showDeleteBox && (
                  <form
                    onSubmit={handleDeleteAccount}
                    className="bg-red-50 dark:bg-red-500/5 border border-red-200 dark:border-red-500/25 rounded-xl p-3.5 space-y-2.5"
                  >
                    {deleteError && (
                      <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
                        <AlertCircle size={14} /> {deleteError}
                      </p>
                    )}
                    <input
                      type="password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="Enter password to confirm permanent deletion"
                      required
                      className="w-full bg-white dark:bg-dark-900 border border-red-300 dark:border-red-500/30 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={deleteLoading}
                        className="bg-red-600 hover:bg-red-500 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5"
                      >
                        {deleteLoading ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowDeleteBox(false);
                          setDeletePassword('');
                          setDeleteError('');
                        }}
                        className="bg-slate-200 dark:bg-dark-750 text-slate-700 dark:text-gray-300 px-3 py-1.5 rounded-lg text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}

          {activeTab === 'activity' && (
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-gray-300">
                Your Recent Account &amp; Security Events (SQLite)
              </h4>
              {eventsLoading ? (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-gray-400">
                  <Loader2 className="animate-spin mx-auto mb-2 text-violet-600 dark:text-primary-400" size={20} />
                  Loading activity...
                </div>
              ) : securityEvents.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-gray-500 bg-slate-50 dark:bg-dark-900/60 p-4 rounded-xl border border-slate-200 dark:border-white/5">
                  No recorded security events yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                  {securityEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="bg-slate-50 dark:bg-dark-900/70 border border-slate-200 dark:border-white/10 rounded-xl p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-700 dark:bg-primary-500/15 dark:text-primary-300 font-mono text-[10px] font-bold">
                          {ev.event_type}
                        </span>
                        <span className="text-[10px] text-slate-400 dark:text-gray-500">
                          {ev.created_at ? formatUtcDate(ev.created_at) : ''}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-gray-400 font-mono truncate">
                        {ev.details}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-dark-900/80 border-t border-slate-200 dark:border-white/10 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={async () => {
              onClose();
              await logout();
            }}
            className="flex items-center gap-2 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 px-3 py-2 rounded-lg transition-colors"
          >
            <LogOut size={15} /> Sign Out
          </button>

          <button
            type="button"
            onClick={onClose}
            className="bg-slate-200 hover:bg-slate-300 dark:bg-dark-750 dark:hover:bg-dark-700 text-slate-800 dark:text-gray-200 px-4 py-2 rounded-lg text-xs font-semibold transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
