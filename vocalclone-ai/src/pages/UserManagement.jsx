import { useState, useEffect, useCallback } from 'react';
import {
  Users,
  UserPlus,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  Edit2,
  Key,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  RefreshCw,
  Activity,
  Mic,
  Music,
  Monitor,
} from 'lucide-react';
import {
  getUsers,
  createUser,
  updateUser,
  resetUserPassword,
  deleteUser,
  getActivityLogs,
} from '../api/axiosConfig';
import { useAuth } from '../context/useAuth';
import { formatUtcDate, getPasswordChecks, isValidEmail } from '../utils/authValidation';

export default function UserManagement() {
  const { user: currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [summary, setSummary] = useState({ total: 0, active: 0, inactive: 0, admins: 0 });
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [logsLoading, setLogsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [logFilter, setLogFilter] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  const [formState, setFormState] = useState({
    name: '',
    email: '',
    password: '',
    role: 'user',
    organization: 'GLA University',
    is_active: true,
  });
  const [newPasswordInput, setNewPasswordInput] = useState('');

  const showToast = (msg) => {
    setSuccess(msg);
    setTimeout(() => setSuccess(''), 3500);
  };

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getUsers({
        q: search,
        role: roleFilter,
        status: statusFilter,
        limit: 100,
      });
      setUsers(res.data.users || []);
      if (res.data.summary) {
        setSummary(res.data.summary);
      }
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to load users from database');
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter]);

  const fetchLogs = useCallback(async () => {
    setLogsLoading(true);
    setError('');
    try {
      const res = await getActivityLogs({ limit: 80, event_type: logFilter });
      setLogs(res.data || []);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to load activity logs');
    } finally {
      setLogsLoading(false);
    }
  }, [logFilter]);

  useEffect(() => {
    if (activeTab === 'users') {
      const timer = setTimeout(fetchUsers, 200);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(fetchLogs, 200);
    return () => clearTimeout(timer);
  }, [activeTab, fetchUsers, fetchLogs]);

  const openCreateModal = () => {
    setModalError('');
    setFormState({
      name: '',
      email: '',
      password: '',
      role: 'user',
      organization: 'GLA University',
      is_active: true,
    });
    setShowCreateModal(true);
  };

  const openEditModal = (u) => {
    setModalError('');
    setFormState({
      name: u.name,
      email: u.email,
      password: '',
      role: u.role,
      organization: u.organization || 'GLA University',
      is_active: u.is_active,
    });
    setEditingUser(u);
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setModalError('');
    if (!isValidEmail(formState.email)) {
      setModalError('Please enter a valid email address');
      return;
    }
    const pwChecks = getPasswordChecks(formState.password, formState.email, formState.name);
    if (!pwChecks.isValid) {
      setModalError(pwChecks.validationError || 'Please enter a stronger password');
      return;
    }
    setSubmitting(true);
    try {
      await createUser(formState);
      setShowCreateModal(false);
      showToast('User created in database successfully');
      fetchUsers();
    } catch (err) {
      setModalError(err.response?.data?.detail || 'Failed to create user');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateUser = async (e) => {
    e.preventDefault();
    if (!editingUser) return;
    setModalError('');
    if (!isValidEmail(formState.email)) {
      setModalError('Please enter a valid email address');
      return;
    }
    setSubmitting(true);
    try {
      await updateUser(editingUser.id, {
        name: formState.name,
        email: formState.email,
        role: formState.role,
        organization: formState.organization,
        is_active: formState.is_active,
      });
      setEditingUser(null);
      showToast('User updated successfully');
      fetchUsers();
    } catch (err) {
      setModalError(err.response?.data?.detail || 'Failed to update user');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (u) => {
    setError('');
    try {
      await updateUser(u.id, { is_active: !u.is_active });
      showToast(`${u.name} is now ${!u.is_active ? 'active' : 'suspended'}`);
      fetchUsers();
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not update user status');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    setModalError('');
    const pwChecks = getPasswordChecks(newPasswordInput, resetTarget.email, resetTarget.name);
    if (!pwChecks.isValid) {
      setModalError(pwChecks.validationError || 'Password must be at least 8 chars with A-Z, a-z, 0-9');
      return;
    }
    setSubmitting(true);
    try {
      await resetUserPassword(resetTarget.id, newPasswordInput);
      setResetTarget(null);
      setNewPasswordInput('');
      showToast(`Password reset for ${resetTarget.email}`);
      fetchUsers();
    } catch (err) {
      setModalError(err.response?.data?.detail || 'Failed to reset password');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUser = async (u) => {
    if (!window.confirm(`Delete user "${u.name}" (${u.email}) and all their audio data from the database?`)) {
      return;
    }
    setError('');
    try {
      await deleteUser(u.id);
      showToast(`Deleted user ${u.email}`);
      fetchUsers();
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to delete user');
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-7 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-700 border border-sky-200 dark:bg-cyan-500/15 dark:text-cyan-400 dark:border-cyan-500/30">
              SQLite Database Administration
            </span>
          </div>
          <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-3">
            <Users className="text-violet-600 dark:text-primary-400" size={32} />
            User &amp; Access Management
          </h2>
          <p className="text-slate-600 dark:text-gray-400 text-xs sm:text-sm mt-1">
            Manage registered accounts, roles, active sessions, and audit logs stored in the database.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={activeTab === 'users' ? fetchUsers : fetchLogs}
            className="p-2.5 rounded-xl bg-white hover:bg-slate-100 dark:bg-dark-850 dark:hover:bg-dark-750 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white transition-colors"
            title="Refresh"
          >
            <RefreshCw size={16} />
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 shadow-sm transition-all"
          >
            <UserPlus size={16} /> Add User
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel p-4 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-500 dark:text-gray-400 font-medium block">Total Users</span>
            <span className="text-2xl font-extrabold text-slate-900 dark:text-white">{summary.total}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-violet-100 dark:bg-primary-500/15 text-violet-600 dark:text-primary-400 flex items-center justify-center">
            <Users size={20} />
          </div>
        </div>

        <div className="glass-panel p-4 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-500 dark:text-gray-400 font-medium block">Active Accounts</span>
            <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">{summary.active}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <UserCheck size={20} />
          </div>
        </div>

        <div className="glass-panel p-4 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-500 dark:text-gray-400 font-medium block">Administrators</span>
            <span className="text-2xl font-extrabold text-sky-600 dark:text-cyan-400">{summary.admins}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-cyan-500/15 text-sky-600 dark:text-cyan-400 flex items-center justify-center">
            <ShieldCheck size={20} />
          </div>
        </div>

        <div className="glass-panel p-4 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-500 dark:text-gray-400 font-medium block">Suspended</span>
            <span className="text-2xl font-extrabold text-amber-600 dark:text-amber-400">{summary.inactive}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <UserX size={20} />
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-3.5 rounded-xl flex items-center gap-2 text-xs">
          <AlertCircle size={17} /> {error}
        </div>
      )}

      {success && (
        <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 p-3.5 rounded-xl flex items-center gap-2 text-xs">
          <CheckCircle2 size={17} /> {success}
        </div>
      )}

      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-white/10 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
            activeTab === 'users'
              ? 'bg-violet-100 text-violet-700 border border-violet-200 dark:bg-primary-500/20 dark:text-primary-300 dark:border-primary-500/40'
              : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-gray-400 dark:hover:text-white dark:hover:bg-dark-850'
          }`}
        >
          <Users size={15} /> Users Directory
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
            activeTab === 'logs'
              ? 'bg-sky-100 text-sky-700 border border-sky-200 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/40'
              : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-gray-400 dark:hover:text-white dark:hover:bg-dark-850'
          }`}
        >
          <Activity size={15} /> Audit Activity Logs
        </button>
      </div>

      {activeTab === 'users' ? (
        <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col md:flex-row gap-3 justify-between">
            <div className="relative flex-1 max-w-md">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, email, or organization..."
                className="w-full bg-white dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="bg-white dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2.5 text-xs text-slate-700 dark:text-gray-200 focus:outline-none focus:ring-1 focus:ring-violet-500"
              >
                <option value="all">All Roles</option>
                <option value="admin">Admins</option>
                <option value="user">Users</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-white dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2.5 text-xs text-slate-700 dark:text-gray-200 focus:outline-none focus:ring-1 focus:ring-violet-500"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="inactive">Suspended</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="py-12 text-center">
              <Loader2 className="animate-spin mx-auto text-violet-600 dark:text-primary-500 mb-2" size={30} />
              <p className="text-xs text-slate-500 dark:text-gray-400">Loading database users...</p>
            </div>
          ) : users.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-gray-400">
              No users match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400">
                    <th className="pb-3 font-semibold">User</th>
                    <th className="pb-3 font-semibold">Role</th>
                    <th className="pb-3 font-semibold">Status</th>
                    <th className="pb-3 font-semibold">DB Usage</th>
                    <th className="pb-3 font-semibold">Last Login</th>
                    <th className="pb-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                  {users.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.02] transition-colors">
                        <td className="py-3.5 pr-4">
                          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            {u.name}
                            {isSelf && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 dark:bg-primary-500/20 dark:text-primary-300">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-gray-400">{u.email}</div>
                          <div className="text-[10px] text-slate-400 dark:text-gray-500">{u.organization}</div>
                        </td>

                        <td className="py-3.5 pr-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              u.role === 'admin'
                                ? 'bg-sky-100 text-sky-700 border border-sky-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30'
                                : 'bg-violet-100 text-violet-700 border border-violet-200 dark:bg-primary-500/15 dark:text-primary-300 dark:border-primary-500/30'
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>

                        <td className="py-3.5 pr-4">
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(u)}
                            disabled={isSelf}
                            title={isSelf ? 'Cannot suspend your own account' : 'Click to toggle active status'}
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold transition-all disabled:opacity-60 ${
                              u.is_active
                                ? 'bg-emerald-100 text-emerald-700 border border-emerald-200 hover:bg-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30'
                                : 'bg-red-100 text-red-700 border border-red-200 hover:bg-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30'
                            }`}
                          >
                            {u.is_active ? 'Active' : 'Suspended'}
                          </button>
                        </td>

                        <td className="py-3.5 pr-4">
                          <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-gray-300">
                            <span className="flex items-center gap-1" title="Voice Profiles">
                              <Mic size={12} className="text-violet-600 dark:text-primary-400" /> {u.profilesCount}
                            </span>
                            <span className="flex items-center gap-1" title="Generated Speech">
                              <Music size={12} className="text-sky-600 dark:text-cyan-400" /> {u.generationsCount}
                            </span>
                            <span className="flex items-center gap-1" title="Active Sessions">
                              <Monitor size={12} className="text-emerald-600 dark:text-emerald-400" /> {u.activeSessionsCount}
                            </span>
                          </div>
                        </td>

                        <td className="py-3.5 pr-4 text-[11px] text-slate-500 dark:text-gray-400 whitespace-nowrap">
                          {u.last_login ? formatUtcDate(u.last_login) : 'Never'}
                        </td>

                        <td className="py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(u)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-violet-600 dark:text-gray-400 dark:hover:text-primary-300 hover:bg-violet-50 dark:hover:bg-primary-500/10 transition-colors"
                              title="Edit User"
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setModalError('');
                                setNewPasswordInput('');
                                setResetTarget(u);
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 dark:text-gray-400 dark:hover:text-cyan-300 hover:bg-sky-50 dark:hover:bg-cyan-500/10 transition-colors"
                              title="Reset Password"
                            >
                              <Key size={14} />
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(u)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:text-gray-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                                title="Delete User"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Recent Database Audit Events</h3>
            <div className="relative w-64">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" />
              <input
                type="text"
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value)}
                placeholder="Filter event type (e.g. LOGIN)"
                className="w-full bg-white dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
          </div>

          {logsLoading ? (
            <div className="py-10 text-center">
              <Loader2 className="animate-spin mx-auto text-sky-600 dark:text-cyan-400 mb-2" size={28} />
              <p className="text-xs text-slate-500 dark:text-gray-400">Loading audit logs...</p>
            </div>
          ) : logs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-gray-400 text-center py-8">No audit log records found.</p>
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="bg-slate-50 dark:bg-dark-900/70 border border-slate-200 dark:border-white/5 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-violet-100 text-violet-700 dark:bg-primary-500/15 dark:text-primary-300 font-mono text-[10px] font-bold">
                        {log.event_type}
                      </span>
                      {log.user_email && (
                        <span className="text-slate-700 dark:text-gray-300 font-medium">
                          {log.user_name} ({log.user_email})
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-gray-400 font-mono truncate">{log.details}</p>
                  </div>
                  <span className="text-[10px] text-slate-400 dark:text-gray-500 whitespace-nowrap shrink-0">
                    {log.created_at ? formatUtcDate(log.created_at) : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit User Modal */}
      {(showCreateModal || editingUser) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-white/10 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingUser ? 'Edit User Account' : 'Create New User'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingUser(null);
                }}
                className="text-slate-400 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            {modalError && (
              <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 text-xs p-3 rounded-xl flex items-center gap-2">
                <AlertCircle size={15} /> {modalError}
              </div>
            )}

            <form
              onSubmit={editingUser ? handleUpdateUser : handleCreateUser}
              className="space-y-3.5"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-gray-300 mb-1">Full Name</label>
                <input
                  type="text"
                  value={formState.name}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  required
                  minLength={2}
                  className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-gray-300 mb-1">Email</label>
                <input
                  type="email"
                  value={formState.email}
                  onChange={(e) => setFormState({ ...formState, email: e.target.value })}
                  required
                  className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                />
              </div>

              {!editingUser && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-gray-300 mb-1">Initial Password</label>
                  <input
                    type="password"
                    value={formState.password}
                    onChange={(e) => setFormState({ ...formState, password: e.target.value })}
                    required
                    minLength={8}
                    placeholder="8+ chars (A-Z, a-z, 0-9)"
                    className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-gray-300 mb-1">Organization</label>
                <input
                  type="text"
                  value={formState.organization}
                  onChange={(e) => setFormState({ ...formState, organization: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-gray-300 mb-1">Role</label>
                  <select
                    value={formState.role}
                    onChange={(e) => setFormState({ ...formState, role: e.target.value })}
                    disabled={editingUser?.id === currentUser?.id}
                    className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none"
                  >
                    <option value="user">User</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-gray-300 mb-1">Account Status</label>
                  <select
                    value={formState.is_active ? 'active' : 'inactive'}
                    onChange={(e) =>
                      setFormState({ ...formState, is_active: e.target.value === 'active' })
                    }
                    disabled={editingUser?.id === currentUser?.id}
                    className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Suspended</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateModal(false);
                    setEditingUser(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-dark-750 text-slate-700 dark:text-gray-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5"
                >
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  {editingUser ? 'Save Changes' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-white/10 rounded-2xl w-full max-w-sm p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Reset User Password</h3>
              <button type="button" onClick={() => setResetTarget(null)} className="text-slate-400 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-gray-400">
              Set a new password for <strong className="text-slate-900 dark:text-white">{resetTarget.email}</strong>. Their active sessions will be revoked.
            </p>
            {modalError && (
              <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 text-xs p-3 rounded-xl flex items-center gap-2">
                <AlertCircle size={15} /> {modalError}
              </div>
            )}
            <form onSubmit={handleResetPassword} className="space-y-3">
              <input
                type="password"
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                required
                minLength={8}
                placeholder="New password (8+ chars, A-Z, a-z, 0-9)"
                className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-dark-750 text-slate-700 dark:text-gray-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white flex items-center gap-1.5"
                >
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  Reset Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
