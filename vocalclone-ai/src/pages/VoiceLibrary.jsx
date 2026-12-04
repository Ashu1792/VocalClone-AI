import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getVoiceProfiles,
  deleteVoiceProfile,
  renameVoiceProfile,
  uploadAudio,
  processAudio,
  retrainVoice,
} from '../api/axiosConfig';
import { useAuth } from '../context/useAuth';
import {
  Mic,
  Library,
  Trash2,
  Wand2,
  Volume2,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Edit2,
  RefreshCw,
  X,
  Upload,
} from 'lucide-react';

export default function VoiceLibrary() {
  const { refreshUser } = useAuth();
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [playingUrl, setPlayingUrl] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [editingProfile, setEditingProfile] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [retrainTarget, setRetrainTarget] = useState(null);
  const [retrainFile, setRetrainFile] = useState(null);
  const [retraining, setRetraining] = useState(false);

  const audioRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    getVoiceProfiles()
      .then((profRes) => {
        if (cancelled) return;
        setProfiles(profRes.data || []);
      })
      .catch(() => {
        if (!cancelled) setError('Failed to fetch voice profiles');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const handlePlaySample = (audioUrl) => {
    if (!audioUrl) return;
    if (audioRef.current && playingUrl === audioUrl) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        audioRef.current.play().catch(() => setError('Unable to play sample audio'));
        setIsPlaying(true);
      }
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
    }

    const audio = new Audio(audioUrl);
    audio.onended = () => setIsPlaying(false);
    audio.onerror = () => {
      setIsPlaying(false);
      setError('Sample audio file could not be loaded');
    };
    audio.play().catch(() => setError('Unable to play sample audio'));
    audioRef.current = audio;
    setPlayingUrl(audioUrl);
    setIsPlaying(true);
  };

  const handleDeleteProfile = async (voiceId) => {
    if (!window.confirm('Are you sure you want to delete this voice profile?')) return;
    setError('');
    try {
      await deleteVoiceProfile(voiceId);
      setProfiles((prev) => prev.filter((p) => p.id !== voiceId));
      setSuccess('Voice profile deleted from database');
      refreshUser();
      setTimeout(() => setSuccess(''), 3000);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to delete voice profile');
    }
  };

  const openEditModal = (p) => {
    setEditingProfile(p);
    setEditName(p.profile_name || '');
    setEditDesc(p.description || '');
    setError('');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingProfile || !editName.trim()) return;
    setSavingEdit(true);
    setError('');
    try {
      await renameVoiceProfile(editingProfile.id, editName.trim(), editDesc.trim());
      setProfiles((prev) =>
        prev.map((p) =>
          p.id === editingProfile.id
            ? { ...p, profile_name: editName.trim(), description: editDesc.trim() }
            : p
        )
      );
      setEditingProfile(null);
      setSuccess('Voice profile updated in database');
      setTimeout(() => setSuccess(''), 3000);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to update voice profile');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRetrainSubmit = async (e) => {
    e.preventDefault();
    if (!retrainTarget || !retrainFile) return;
    setRetraining(true);
    setError('');
    try {
      const up = await uploadAudio(retrainFile);
      const proc = await processAudio(up.data.audioId);
      const res = await retrainVoice(retrainTarget.id, [proc.data.processedAudioId]);
      const updated = res.data;
      setProfiles((prev) =>
        prev.map((p) =>
          p.id === retrainTarget.id
            ? {
                ...p,
                pitch_mean: updated.pitchStats?.f0_mean ?? p.pitch_mean,
                vocalType: updated.vocalType ?? p.vocalType,
                tempo: updated.tempo ?? p.tempo,
                sample_count: updated.sampleCount ?? (p.sample_count || 1) + 1,
                active_speech_sec: updated.activeSpeechSec ?? p.active_speech_sec,
                snr_db: updated.snrDb ?? p.snr_db,
                consistency_score:
                  updated.trainingMetrics?.intra_speaker_consistency ?? p.consistency_score,
              }
            : p
        )
      );
      setRetrainTarget(null);
      setRetrainFile(null);
      setSuccess('Voice model retrained and saved to database!');
      setTimeout(() => setSuccess(''), 3500);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to retrain voice model');
    } finally {
      setRetraining(false);
    }
  };

  const handleUseVoiceInStudio = (profile) => {
    navigate('/dashboard', {
      state: {
        selectedVoice: {
          id: profile.id,
          name: profile.profile_name || profile.name,
          gender: profile.gender_est || profile.gender || 'male',
          pitchMean: profile.pitch_mean || profile.pitchMean || 135,
          vocalType:
            profile.vocalType || (profile.gender_est === 'female' ? 'Soprano' : 'Baritone'),
          sampleAudio: profile.referenceAudioUrl || profile.sampleAudio,
          snrDb: profile.snr_db,
          consistencyScore: profile.consistency_score,
          embeddingDimensions: profile.embeddingDimensions || 256,
        },
      },
    });
  };

  const filteredProfiles = profiles.filter(
    (p) =>
      (p.profile_name || '').toLowerCase().includes(search.toLowerCase()) ||
      (p.description || '').toLowerCase().includes(search.toLowerCase()) ||
      (p.vocalType || '').toLowerCase().includes(search.toLowerCase()) ||
      (p.gender_est || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in duration-300">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-3">
            <Library className="text-violet-600 dark:text-primary-400" size={32} />
            Voice Library &amp; Speaker Models
          </h2>
          <p className="text-slate-600 dark:text-gray-400 text-sm mt-1">
            Preview, retrain, or launch your trained 256-dim neural voice models in the studio.
          </p>
        </div>

        <div className="relative w-full md:w-72">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search voices, registers..."
            className="w-full bg-white dark:bg-dark-850 border border-slate-300 dark:border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
          />
        </div>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-4 rounded-xl flex items-center gap-2 text-sm">
          <AlertCircle size={18} /> {error}
        </div>
      )}

      {success && (
        <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 p-4 rounded-xl flex items-center gap-2 text-sm">
          <CheckCircle2 size={18} /> {success}
        </div>
      )}

      {/* SECTION 1: User's Custom Trained Voice Profiles */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Mic size={18} className="text-violet-600 dark:text-primary-400" />
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Your Trained Few-Shot Voice Models</h3>
            <span className="text-xs px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 border border-violet-200 dark:bg-primary-500/15 dark:text-primary-400 dark:border-primary-500/30 font-semibold">
              {profiles.length} Models
            </span>
          </div>

          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="flex items-center gap-1.5 text-xs text-violet-600 dark:text-primary-400 hover:underline font-semibold"
          >
            <Mic size={14} /> + Clone New Voice
          </button>
        </div>

        {loading ? (
          <div className="text-center py-12">
            <Loader2 className="animate-spin mx-auto text-violet-600 dark:text-primary-500 mb-2" size={32} />
            <p className="text-xs text-slate-500 dark:text-gray-400">Loading your voice models...</p>
          </div>
        ) : filteredProfiles.length === 0 ? (
          <div className="glass-panel rounded-2xl p-8 text-center space-y-3">
            <Mic size={40} className="mx-auto text-slate-400 dark:text-gray-600" />
            <h4 className="text-base font-semibold text-slate-800 dark:text-gray-300">No Trained Voice Models Found</h4>
            <p className="text-xs text-slate-500 dark:text-gray-400 max-w-sm mx-auto">
              Upload or record your own voice sample in the Studio to train a new neural voice model.
            </p>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="mt-2 inline-flex items-center gap-2 bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold px-4 py-2.5 rounded-xl transition-colors"
            >
              <Wand2 size={15} /> Go to Voice Studio
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProfiles.map((p) => {
              const isThisPlaying = isPlaying && playingUrl === p.referenceAudioUrl;
              const consistency =
                p.consistency_score != null && p.consistency_score > 0
                  ? `${Math.round(p.consistency_score * 100)}%`
                  : '—';
              return (
                <div
                  key={p.id}
                  className="glass-panel glass-panel-hover rounded-2xl p-5 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-violet-600 to-sky-500 flex items-center justify-center font-bold text-white text-sm shrink-0">
                          <Mic size={18} />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {p.profile_name || 'Cloned Voice'}
                          </h4>
                          <span className="text-[11px] text-slate-500 dark:text-gray-400 capitalize block">
                            {p.vocalType || p.gender_est || 'Voice'} &bull; {Math.round(p.pitch_mean || 135)} Hz &bull;{' '}
                            {p.sample_count || 1} sample{(p.sample_count || 1) > 1 ? 's' : ''}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(p)}
                          className="text-slate-400 hover:text-violet-600 dark:text-gray-500 dark:hover:text-primary-300 p-1.5 rounded-lg hover:bg-violet-50 dark:hover:bg-primary-500/10 transition-colors"
                          title="Rename or edit notes"
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRetrainTarget(p);
                            setRetrainFile(null);
                          }}
                          className="text-slate-400 hover:text-sky-600 dark:text-gray-500 dark:hover:text-cyan-300 p-1.5 rounded-lg hover:bg-sky-50 dark:hover:bg-cyan-500/10 transition-colors"
                          title="Add audio sample & retrain"
                        >
                          <RefreshCw size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProfile(p.id)}
                          className="text-slate-400 hover:text-red-600 dark:text-gray-500 dark:hover:text-red-400 p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                          title="Delete profile"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {p.description && (
                      <p className="text-[11px] text-slate-500 dark:text-gray-400 line-clamp-2">{p.description}</p>
                    )}

                    <div className="grid grid-cols-3 gap-2 bg-slate-50 dark:bg-dark-900/60 p-2.5 rounded-xl text-[11px] border border-slate-200 dark:border-white/5">
                      <div>
                        <span className="text-slate-500 dark:text-gray-500 block text-[10px]">Consistency</span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">{consistency}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-gray-500 block text-[10px]">SNR</span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {p.snr_db ? `${Math.round(p.snr_db)} dB` : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-gray-500 block text-[10px]">Embedding</span>
                        <span className="font-semibold text-violet-600 dark:text-primary-400">
                          {p.embeddingDimensions || 256}-d L2
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {p.referenceAudioUrl && (
                      <button
                        type="button"
                        onClick={() => handlePlaySample(p.referenceAudioUrl)}
                        className={`py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                          isThisPlaying
                            ? 'bg-sky-100 text-sky-700 border border-sky-300 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/30'
                            : 'bg-slate-100 hover:bg-slate-200 dark:bg-dark-750 dark:hover:bg-dark-700 text-slate-700 dark:text-gray-200'
                        }`}
                      >
                        <Volume2 size={14} /> {isThisPlaying ? 'Pause' : 'Ref'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleUseVoiceInStudio(p)}
                      className="flex-1 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-xs py-2.5 rounded-xl font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-all"
                    >
                      <Wand2 size={14} /> Synthesize
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Rename / Edit Profile Modal */}
      {editingProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-white/10 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Edit Voice Profile</h3>
              <button
                type="button"
                onClick={() => setEditingProfile(null)}
                className="text-slate-400 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-gray-300 mb-1">Profile Name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  maxLength={100}
                  className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-gray-300 mb-1">Description</label>
                <input
                  type="text"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  maxLength={250}
                  className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProfile(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-dark-750 text-slate-700 dark:text-gray-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5"
                >
                  {savingEdit && <Loader2 size={14} className="animate-spin" />}
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Retrain Voice Model Modal */}
      {retrainTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-white/10 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Add Sample &amp; Retrain Voice</h3>
              <button
                type="button"
                onClick={() => setRetrainTarget(null)}
                className="text-slate-400 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-gray-400">
              Upload another clean recording of <strong className="text-slate-900 dark:text-white">{retrainTarget.profile_name}</strong> to refine its 256-dim WeSpeaker centroid and Mimi Flow-LM voice state.
            </p>
            <form onSubmit={handleRetrainSubmit} className="space-y-4">
              <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-300 dark:border-white/15 hover:border-sky-500 rounded-xl p-5 cursor-pointer bg-slate-50 dark:bg-dark-900/60">
                <Upload size={20} className="text-sky-600 dark:text-cyan-400" />
                <span className="text-xs text-slate-700 dark:text-gray-300 font-medium">
                  {retrainFile ? retrainFile.name : 'Choose WAV / MP3 / M4A / OGG / WebM / FLAC'}
                </span>
                <input
                  type="file"
                  accept=".wav,.mp3,.m4a,.ogg,.webm,.flac,audio/*"
                  onChange={(e) => setRetrainFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRetrainTarget(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-dark-750 text-slate-700 dark:text-gray-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!retrainFile || retraining}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white flex items-center gap-1.5 disabled:opacity-50"
                >
                  {retraining && <Loader2 size={14} className="animate-spin" />}
                  {retraining ? 'Retraining...' : 'Retrain Model'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
