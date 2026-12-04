import { useState, useEffect } from 'react';
import {
  Database,
  RefreshCw,
  Search,
  Loader2,
  AlertCircle,
  Mic,
  Music,
  FileAudio,
  Activity,
  Monitor,
  Sliders,
  Sparkles,
  Download,
  ShieldCheck,
} from 'lucide-react';
import { getDatabaseRecords } from '../api/axiosConfig';
import { useAuth } from '../context/useAuth';
import { formatUtcDate } from '../utils/authValidation';

const RECORD_TABS = [
  { id: 'speechRequests', label: 'Speech Generations', icon: Music },
  { id: 'voiceProfiles', label: 'Voice Profiles', icon: Mic },
  { id: 'trainingRuns', label: 'Training Runs', icon: Sliders },
  { id: 'voiceSamples', label: 'Uploaded Samples', icon: FileAudio },
  { id: 'processedAudio', label: 'Processed Clips', icon: Sparkles },
  { id: 'sessions', label: 'Auth Sessions', icon: Monitor },
  { id: 'systemLogs', label: 'Audit Logs', icon: Activity },
];

export default function DatabaseRecords() {
  const { isAdmin } = useAuth();
  const [scope, setScope] = useState('mine');
  const [activeTab, setActiveTab] = useState('speechRequests');
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchRecords = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getDatabaseRecords({ scope, limit: 100 });
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to load SQLite database records');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    getDatabaseRecords({ scope, limit: 100 })
      .then((res) => {
        if (!cancelled) {
          setData(res.data);
          setError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.response?.data?.detail || 'Failed to load SQLite database records');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scope]);

  const rows = (data?.[activeTab] || []).filter((item) => {
    if (!search.trim()) return true;
    const term = search.trim().toLowerCase();
    return JSON.stringify(item).toLowerCase().includes(term);
  });

  const tableTotals = data?.tableTotals || {};

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6 bg-gradient-to-r from-white via-sky-50/70 to-indigo-50/60 dark:from-dark-900/90 dark:via-dark-850/90 dark:to-dark-900/90">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-700 border border-sky-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30">
                Live SQLite Persistence Explorer
              </span>
              <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
                11 Tables Active
              </span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
              <Database className="text-indigo-600 dark:text-primary-400" size={28} />
              Database Records
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-gray-400">
              Inspect every persisted sample, processed clip, trained voice model, training run, speech generation, session, and audit log in SQLite.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isAdmin && (
              <div className="inline-flex bg-white dark:bg-dark-900 border border-slate-200 dark:border-white/10 p-1 rounded-xl text-xs">
                <button
                  type="button"
                  onClick={() => setScope('mine')}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
                    scope === 'mine'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  My Records
                </button>
                <button
                  type="button"
                  onClick={() => setScope('all')}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-all flex items-center gap-1 ${
                    scope === 'all'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <ShieldCheck size={13} /> All DB Records
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={fetchRecords}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white hover:bg-slate-100 dark:bg-dark-850 dark:hover:bg-dark-750 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-200 shadow-sm transition-colors"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Global SQLite Table Counts */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
        {[
          { label: 'Users', val: tableTotals.users },
          { label: 'Sessions', val: tableTotals.user_sessions },
          { label: 'Samples', val: tableTotals.voice_samples },
          { label: 'Voice Profiles', val: tableTotals.voice_profiles },
          { label: 'Training Runs', val: tableTotals.voice_training_runs },
          { label: 'Speech Audio', val: tableTotals.speech_requests },
        ].map((card) => (
          <div
            key={card.label}
            className="glass-panel rounded-xl p-3.5 text-center"
          >
            <span className="text-xl font-extrabold text-slate-900 dark:text-white block">
              {card.val ?? '—'}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-gray-400">
              {card.label}
            </span>
          </div>
        ))}
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-4 rounded-xl flex items-center gap-2 text-xs">
          <AlertCircle size={17} /> {error}
        </div>
      )}

      {/* Table Selector & Search */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {RECORD_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              const count = data?.[tab.id]?.length ?? 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-dark-900 dark:hover:bg-dark-800 text-slate-600 dark:text-gray-400'
                  }`}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-white dark:bg-dark-800 text-slate-700 dark:text-gray-300'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-64 shrink-0">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter records..."
              className="w-full bg-white dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center">
            <Loader2 className="animate-spin mx-auto text-indigo-600 dark:text-primary-400 mb-2" size={30} />
            <p className="text-xs text-slate-500 dark:text-gray-400">Querying SQLite records...</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-gray-400">
            No database records found in this table for the selected scope.
          </div>
        ) : (
          <div className="overflow-x-auto">
            {activeTab === 'speechRequests' && (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400">
                    <th className="pb-3 font-semibold">Voice Profile</th>
                    <th className="pb-3 font-semibold">Synthesized Script</th>
                    <th className="pb-3 font-semibold">Similarity</th>
                    <th className="pb-3 font-semibold">Latency / Duration</th>
                    <th className="pb-3 font-semibold">Timestamp</th>
                    <th className="pb-3 font-semibold text-right">Audio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {r.profile_name || r.voice_id?.slice(0, 8)}
                        {r.user_email && <span className="block text-[10px] text-slate-400 font-normal">{r.user_email}</span>}
                      </td>
                      <td className="py-3 pr-3 text-slate-600 dark:text-gray-300 max-w-xs truncate">{r.input_text}</td>
                      <td className="py-3 pr-3">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30 font-bold text-[10px]">
                          {Math.round((r.similarity_score || 0) * 100)}%
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-slate-600 dark:text-gray-300 font-mono text-[11px]">
                        {r.generation_time_sec}s / {r.duration_sec || 0}s
                      </td>
                      <td className="py-3 pr-3 text-slate-500 dark:text-gray-400 whitespace-nowrap text-[11px]">
                        {formatUtcDate(r.created_at)}
                      </td>
                      <td className="py-3 text-right">
                        <a
                          href={`${r.audioUrl}&download=1`}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-primary-400 hover:underline"
                        >
                          <Download size={12} /> WAV
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'voiceProfiles' && (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400">
                    <th className="pb-3 font-semibold">Profile Name</th>
                    <th className="pb-3 font-semibold">Register &amp; Pitch</th>
                    <th className="pb-3 font-semibold">Samples</th>
                    <th className="pb-3 font-semibold">Consistency</th>
                    <th className="pb-3 font-semibold">SNR / Loss</th>
                    <th className="pb-3 font-semibold">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">
                        {r.profile_name}
                        {r.user_email && <span className="block text-[10px] text-slate-400 font-normal">{r.user_email}</span>}
                      </td>
                      <td className="py-3 pr-3 text-slate-600 dark:text-gray-300 capitalize">
                        {r.vocal_type || r.gender_est} &bull; {Math.round(r.pitch_mean || 0)} Hz
                      </td>
                      <td className="py-3 pr-3 text-slate-600 dark:text-gray-300">{r.sample_count || 1}</td>
                      <td className="py-3 pr-3 font-bold text-emerald-600 dark:text-emerald-400">
                        {r.consistency_score ? `${Math.round(r.consistency_score * 100)}%` : '—'}
                      </td>
                      <td className="py-3 pr-3 font-mono text-[11px] text-slate-600 dark:text-gray-300">
                        {r.snr_db ? `${Math.round(r.snr_db)} dB` : '—'} / {r.training_loss ? Number(r.training_loss).toFixed(3) : '—'}
                      </td>
                      <td className="py-3 text-slate-500 dark:text-gray-400 whitespace-nowrap text-[11px]">
                        {formatUtcDate(r.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'trainingRuns' && (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400">
                    <th className="pb-3 font-semibold">Voice Model</th>
                    <th className="pb-3 font-semibold">Run Type</th>
                    <th className="pb-3 font-semibold">Epochs</th>
                    <th className="pb-3 font-semibold">Loss (Init &rarr; Final)</th>
                    <th className="pb-3 font-semibold">Segments Kept</th>
                    <th className="pb-3 font-semibold">Consistency</th>
                    <th className="pb-3 font-semibold">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">
                        {r.profile_name || r.voice_id?.slice(0, 8)}
                      </td>
                      <td className="py-3 pr-3 uppercase text-[10px] font-bold text-indigo-600 dark:text-primary-400">
                        {r.run_type}
                      </td>
                      <td className="py-3 pr-3 font-mono">{r.epochs}</td>
                      <td className="py-3 pr-3 font-mono text-[11px]">
                        {Number(r.initial_loss || 0).toFixed(3)} &rarr; {Number(r.final_loss || 0).toFixed(3)}
                      </td>
                      <td className="py-3 pr-3 font-mono">{r.kept_segments}/{r.segment_count}</td>
                      <td className="py-3 pr-3 font-bold text-emerald-600 dark:text-emerald-400">
                        {r.consistency_score ? `${Math.round(r.consistency_score * 100)}%` : '—'}
                      </td>
                      <td className="py-3 text-slate-500 dark:text-gray-400 whitespace-nowrap text-[11px]">
                        {formatUtcDate(r.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'voiceSamples' && (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400">
                    <th className="pb-3 font-semibold">Original Filename</th>
                    <th className="pb-3 font-semibold">Duration</th>
                    <th className="pb-3 font-semibold">Sample Rate</th>
                    <th className="pb-3 font-semibold">Status</th>
                    <th className="pb-3 font-semibold">Uploaded At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">
                        {r.original_name || r.filename}
                        {r.user_email && <span className="block text-[10px] text-slate-400 font-normal">{r.user_email}</span>}
                      </td>
                      <td className="py-3 pr-3 font-mono">{r.duration ? `${r.duration}s` : '—'}</td>
                      <td className="py-3 pr-3 font-mono">{r.sample_rate ? `${r.sample_rate} Hz` : '—'}</td>
                      <td className="py-3 pr-3">
                        <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30 text-[10px] font-bold uppercase">
                          {r.status}
                        </span>
                      </td>
                      <td className="py-3 text-slate-500 dark:text-gray-400 whitespace-nowrap text-[11px]">
                        {formatUtcDate(r.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'processedAudio' && (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400">
                    <th className="pb-3 font-semibold">Source Sample</th>
                    <th className="pb-3 font-semibold">SNR (dB)</th>
                    <th className="pb-3 font-semibold">Duration</th>
                    <th className="pb-3 font-semibold">Quality Verdict</th>
                    <th className="pb-3 font-semibold">Processed At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">
                        {r.original_name || r.sample_id?.slice(0, 8)}
                      </td>
                      <td className="py-3 pr-3 font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                        {r.snr_db ? `${Number(r.snr_db).toFixed(1)} dB` : '—'}
                      </td>
                      <td className="py-3 pr-3 font-mono">{r.duration ? `${r.duration}s` : '—'}</td>
                      <td className="py-3 pr-3">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30 text-[10px] font-semibold">
                          {r.quality_verdict || r.status}
                        </span>
                      </td>
                      <td className="py-3 text-slate-500 dark:text-gray-400 whitespace-nowrap text-[11px]">
                        {formatUtcDate(r.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'sessions' && (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400">
                    <th className="pb-3 font-semibold">Device / Agent</th>
                    <th className="pb-3 font-semibold">IP Address</th>
                    <th className="pb-3 font-semibold">Status</th>
                    <th className="pb-3 font-semibold">Last Active</th>
                    <th className="pb-3 font-semibold">Expires</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white max-w-xs truncate">
                        {r.device_info || 'Web Browser'}
                        {r.user_email && <span className="block text-[10px] text-slate-400 font-normal">{r.user_email}</span>}
                      </td>
                      <td className="py-3 pr-3 font-mono text-[11px]">{r.ip_address || 'local'}</td>
                      <td className="py-3 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            r.is_revoked
                              ? 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30'
                          }`}
                        >
                          {r.is_revoked ? 'Revoked' : 'Active'}
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-slate-500 dark:text-gray-400 text-[11px] whitespace-nowrap">
                        {formatUtcDate(r.last_used_at || r.created_at)}
                      </td>
                      <td className="py-3 text-slate-500 dark:text-gray-400 text-[11px] whitespace-nowrap">
                        {formatUtcDate(r.expires_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'systemLogs' && (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400">
                    <th className="pb-3 font-semibold">Event Type</th>
                    <th className="pb-3 font-semibold">Details</th>
                    <th className="pb-3 font-semibold text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-primary-500/15 dark:text-primary-300 dark:border-primary-500/30 font-mono text-[10px] font-bold">
                          {r.event_type}
                        </span>
                      </td>
                      <td className="py-3 pr-3 font-mono text-[11px] text-slate-600 dark:text-gray-300 max-w-lg truncate">
                        {r.details}
                      </td>
                      <td className="py-3 text-right text-slate-500 dark:text-gray-400 whitespace-nowrap text-[11px]">
                        {formatUtcDate(r.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
