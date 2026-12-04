import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Clock,
  FileAudio,
  Download,
  Loader2,
  Gauge,
  Zap,
  AlertCircle,
  Search,
  Trash2,
  Copy,
  Check,
  Music,
  Wand2,
} from 'lucide-react';
import { getHistory, deleteHistoryItem } from '../api/axiosConfig';
import { useAuth } from '../context/useAuth';
import { formatUtcDate } from '../utils/authValidation';

export default function History() {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [compareRefIds, setCompareRefIds] = useState({});

  useEffect(() => {
    let cancelled = false;
    getHistory()
      .then((res) => {
        if (!cancelled) setHistory(res.data || []);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setError('Failed to load generation history.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this generated audio recording?')) return;
    setError('');
    try {
      await deleteHistoryItem(id);
      setHistory((prev) => prev.filter((item) => item.id !== id));
      refreshUser();
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to delete record');
    }
  };

  const handleCopyText = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const toggleCompareRef = (id) => {
    setCompareRefIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleOpenInStudio = (item) => {
    if (!item.voiceId) return;
    navigate('/dashboard', {
      state: {
        selectedVoice: {
          id: item.voiceId,
          name: item.profileName || 'Cloned Voice',
          gender: item.gender || 'male',
          pitchMean: item.pitchMean || 135,
          snrDb: item.snrDb,
          consistencyScore: item.consistencyScore,
          sampleAudio: item.referenceAudioUrl,
          embeddingDimensions: 256,
        },
      },
    });
  };

  const filteredHistory = history.filter(
    (item) =>
      (item.text || '').toLowerCase().includes(search.toLowerCase()) ||
      (item.profileName || '').toLowerCase().includes(search.toLowerCase())
  );

  const avgLatency =
    history.length > 0
      ? `${(history.reduce((acc, h) => acc + (h.generationTime ?? 0), 0) / history.length).toFixed(2)}s`
      : '—';

  const avgSimilarity =
    history.length > 0
      ? `${((history.reduce((acc, h) => acc + (h.similarityScore ?? 0), 0) / history.length) * 100).toFixed(1)}%`
      : '—';

  return (
    <div className="max-w-5xl mx-auto space-y-7 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-3">
            <Clock className="text-violet-600 dark:text-primary-400" size={32} />
            Audio Vault &amp; History
          </h2>
          <p className="text-slate-600 dark:text-gray-400 text-xs sm:text-sm mt-0.5">
            Review, replay, compare, and export your database-persisted synthesized voice recordings.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search synthesized texts..."
            className="w-full bg-white dark:bg-dark-850 border border-slate-300 dark:border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="glass-panel p-4 rounded-xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-500 dark:text-gray-400 block font-medium">Total Generated Tracks</span>
            <span className="text-xl font-bold text-slate-900 dark:text-white">{history.length}</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-violet-100 dark:bg-primary-500/15 text-violet-600 dark:text-primary-400 flex items-center justify-center">
            <Music size={18} />
          </div>
        </div>

        <div className="glass-panel p-4 rounded-xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-500 dark:text-gray-400 block font-medium">Average Latency</span>
            <span className="text-xl font-bold text-slate-900 dark:text-white">{avgLatency}</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-sky-100 dark:bg-cyan-500/15 text-sky-600 dark:text-cyan-400 flex items-center justify-center">
            <Zap size={18} />
          </div>
        </div>

        <div className="glass-panel p-4 rounded-xl flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-500 dark:text-gray-400 block font-medium">Mean Cosine Match</span>
            <span className="text-xl font-bold text-emerald-600 dark:text-emerald-400">{avgSimilarity}</span>
          </div>
          <div className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Gauge size={18} />
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-4 rounded-xl flex items-center gap-2 text-xs">
          <AlertCircle size={18} /> {error}
        </div>
      )}

      <div className="glass-panel rounded-2xl p-6 sm:p-8">
        {loading ? (
          <div className="text-center py-14">
            <Loader2 className="animate-spin mx-auto text-violet-600 dark:text-primary-500 mb-3" size={36} />
            <p className="text-slate-500 dark:text-gray-400 text-xs">Loading generation vault...</p>
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="text-center py-14 space-y-3">
            <Clock size={44} className="mx-auto text-slate-400 dark:text-gray-600 mb-2" />
            <h3 className="text-base font-bold text-slate-800 dark:text-gray-300">
              {search ? 'No Matching Audio Tracks' : 'No Speech Generations Yet'}
            </h3>
            <p className="text-slate-500 dark:text-gray-500 text-xs max-w-sm mx-auto">
              {search
                ? 'Try adjusting your search keywords.'
                : 'Synthesized audio tracks will automatically appear here once you generate speech in the Studio.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredHistory.map((item) => (
              <div
                key={item.id}
                className="bg-slate-50/80 dark:bg-dark-900/70 border border-slate-200 dark:border-white/10 hover:border-violet-300 dark:hover:border-primary-500/40 rounded-2xl p-5 transition-all space-y-4 shadow-sm"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-violet-600 to-sky-500 text-white flex items-center justify-center shrink-0">
                      <FileAudio size={18} />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-slate-900 dark:text-white block">
                        {item.profileName || 'Neural Voice Model'}
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-gray-400">
                        {item.date ? formatUtcDate(item.date) : 'Recent'} &bull; {item.gender || 'Voice'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {item.durationSec != null && item.durationSec > 0 && (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-lg bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-300 font-mono">
                        {item.durationSec}s audio
                      </span>
                    )}
                    {item.generationTime != null && (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-lg bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-300 font-mono">
                        <Zap size={11} className="text-violet-600 dark:text-primary-400" /> {item.generationTime}s
                      </span>
                    )}
                    {item.similarityScore != null && (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 font-bold">
                        <Gauge size={11} /> {Math.round(item.similarityScore * 100)}% match
                      </span>
                    )}
                    {item.voiceId && (
                      <button
                        type="button"
                        onClick={() => handleOpenInStudio(item)}
                        className="inline-flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-lg bg-violet-100 hover:bg-violet-200 dark:bg-primary-500/15 dark:hover:bg-primary-500/30 border border-violet-200 dark:border-primary-500/30 text-violet-700 dark:text-primary-300 font-semibold transition-colors"
                        title="Open this voice in Studio"
                      >
                        <Wand2 size={11} /> Use Voice
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:text-gray-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors ml-1"
                      title="Delete audio record"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="relative group bg-white dark:bg-dark-950/70 p-3.5 rounded-xl border border-slate-200 dark:border-white/5">
                  <p className="text-slate-700 dark:text-gray-200 text-xs italic pr-8 leading-relaxed">
                    &ldquo;{item.text}&rdquo;
                  </p>
                  <button
                    type="button"
                    onClick={() => handleCopyText(item.text, item.id)}
                    className="absolute right-3 top-3 text-slate-400 hover:text-slate-700 dark:text-gray-500 dark:hover:text-gray-300 opacity-70 group-hover:opacity-100 transition-opacity"
                    title="Copy text"
                  >
                    {copiedId === item.id ? <Check size={14} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={14} />}
                  </button>
                </div>

                <div className="space-y-2 pt-1">
                  <div className="flex flex-col sm:flex-row items-center gap-3">
                    <audio
                      controls
                      src={item.audioUrl}
                      className="w-full h-9 rounded-lg"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      {item.referenceAudioUrl && (
                        <button
                          type="button"
                          onClick={() => toggleCompareRef(item.id)}
                          className={`text-xs px-3 py-2 rounded-xl font-semibold border transition-colors ${
                            compareRefIds[item.id]
                              ? 'bg-sky-100 text-sky-700 border-sky-300 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/40'
                              : 'bg-white hover:bg-slate-100 dark:bg-dark-850 dark:hover:bg-dark-750 text-slate-700 dark:text-gray-300 border-slate-200 dark:border-white/10'
                          }`}
                        >
                          {compareRefIds[item.id] ? 'Hide Ref' : 'Compare Ref'}
                        </button>
                      )}
                      <a
                        href={`${item.audioUrl}${item.audioUrl?.includes('?') ? '&' : '?'}download=1`}
                        download={`vocalclone_${item.id.slice(0, 8)}.wav`}
                        className="flex items-center gap-1.5 text-xs text-violet-700 dark:text-primary-300 hover:text-violet-900 dark:hover:text-white bg-violet-100 hover:bg-violet-200 dark:bg-primary-500/15 dark:hover:bg-primary-500/30 border border-violet-200 dark:border-primary-500/30 px-3.5 py-2 rounded-xl font-bold whitespace-nowrap transition-colors"
                      >
                        <Download size={14} /> Download WAV
                      </a>
                    </div>
                  </div>

                  {compareRefIds[item.id] && item.referenceAudioUrl && (
                    <div className="bg-sky-50 dark:bg-dark-950/60 border border-sky-200 dark:border-cyan-500/20 rounded-xl p-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
                      <span className="text-[11px] font-semibold text-sky-700 dark:text-cyan-300 whitespace-nowrap">
                        Reference Sample:
                      </span>
                      <audio controls src={item.referenceAudioUrl} className="w-full h-8 rounded-lg" />
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
