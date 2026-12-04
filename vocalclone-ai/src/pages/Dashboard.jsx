import { useState, useEffect, useRef, useMemo } from 'react';
import { useLocation, Link } from 'react-router-dom';
import VoiceUploader from '../components/VoiceUploader';
import TextInput from '../components/TextInput';
import AudioPlayer from '../components/AudioPlayer';
import ThemeToggle from '../components/ThemeToggle';
import { useAuth } from '../context/useAuth';
import {
  Wand2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Gauge,
  Cpu,
  Sparkles,
  Zap,
  Sliders,
  Volume2,
  Mic,
  Library,
  History as HistoryIcon,
  Search,
  Play,
  Pause,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Save,
  Database,
  ShieldCheck,
  Download,
  Music,
  Monitor,
} from 'lucide-react';
import {
  API_BASE_URL,
  uploadAudio,
  processAudio,
  trainVoice,
  generateSpeech,
  getVoiceProfiles,
  getVoiceProfileDetail,
  getHistory,
} from '../api/axiosConfig';

const TONE_PRESETS = [
  { id: 'balanced', label: 'Balanced Studio', stability: 0.65, similarityBoost: 0.75 },
  { id: 'expressive', label: 'Expressive Story', stability: 0.35, similarityBoost: 0.7 },
  { id: 'fidelity', label: 'High-Fidelity Clone', stability: 0.75, similarityBoost: 0.95 },
  { id: 'broadcast', label: 'Crisp Broadcast', stability: 0.85, similarityBoost: 0.8 },
];

function buildEmbeddingBars(embedding) {
  if (!Array.isArray(embedding) || embedding.length === 0) {
    return { bars: [], l2Norm: null };
  }
  const norm = Math.sqrt(embedding.reduce((acc, v) => acc + v * v, 0));
  const bucketCount = 48;
  const bucketSize = Math.max(1, Math.floor(embedding.length / bucketCount));
  const bars = Array.from({ length: bucketCount }, (_, idx) => {
    const start = idx * bucketSize;
    const slice = embedding.slice(start, start + bucketSize);
    const avgMag =
      slice.length > 0
        ? slice.reduce((sum, val) => sum + Math.abs(val), 0) / slice.length
        : 0;
    const height = Math.min(100, Math.max(14, Math.round(avgMag * 480)));
    return {
      height,
      value: slice[0] ?? 0,
      dimStart: start,
      dimEnd: Math.min(embedding.length - 1, start + bucketSize - 1),
    };
  });
  return { bars, l2Norm: norm };
}

export default function Dashboard() {
  const location = useLocation();
  const { user, stats, preferences, refreshUser, savePreferences } = useAuth();
  const initialSelectedVoice = location.state?.selectedVoice || null;

  const [voiceTab, setVoiceTab] = useState('voices');
  const [voiceSearch, setVoiceSearch] = useState('');
  const [savedProfiles, setSavedProfiles] = useState([]);
  const [loadingLists, setLoadingLists] = useState(true);

  // Active selected voice state
  const [voiceId, setVoiceId] = useState(initialSelectedVoice ? initialSelectedVoice.id : null);
  const [profileData, setProfileData] = useState(
    initialSelectedVoice
      ? {
          voiceId: initialSelectedVoice.id,
          profileName: initialSelectedVoice.name,
          gender: initialSelectedVoice.gender || 'male',
          pitchStats: { f0_mean: initialSelectedVoice.pitchMean || 135 },
          embeddingDimensions: initialSelectedVoice.embeddingDimensions || 256,
          vocalType:
            initialSelectedVoice.vocalType ||
            (initialSelectedVoice.gender === 'female' ? 'Soprano' : 'Baritone'),
          snrDb: initialSelectedVoice.snrDb,
          consistencyScore: initialSelectedVoice.consistencyScore,
          embedding: initialSelectedVoice.embedding || [],
        }
      : null
  );
  const [audioMetrics, setAudioMetrics] = useState(
    initialSelectedVoice?.snrDb ? { snr: initialSelectedVoice.snrDb } : null
  );
  const [referenceAudioUrl, setReferenceAudioUrl] = useState(
    initialSelectedVoice?.sampleAudio || null
  );
  const [showAcousticsDetail, setShowAcousticsDetail] = useState(false);

  // Cloning / multi-clip queue state
  const [queuedFiles, setQueuedFiles] = useState([]);
  const [profileNameInput, setProfileNameInput] = useState('');
  const [profileDescInput, setProfileDescInput] = useState('');
  const [cloning, setCloning] = useState(false);
  const [cloneStage, setCloneStage] = useState(0);

  // Inline preview audio
  const previewAudioRef = useRef(null);
  const [previewPlayingUrl, setPreviewPlayingUrl] = useState(null);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);

  // Controlled script text & synthesis controls (initialized from DB preferences if available)
  const [scriptText, setScriptText] = useState('');
  const [stability, setStability] = useState(() => preferences?.default_stability ?? 0.65);
  const [similarityBoost, setSimilarityBoost] = useState(
    () => preferences?.default_similarity_boost ?? 0.75
  );
  const [speed, setSpeed] = useState(() => preferences?.default_speed ?? 1.0);
  const [pitchShift, setPitchShift] = useState(() => preferences?.default_pitch_shift ?? 0.0);
  const [clarityEnhance, setClarityEnhance] = useState(
    () => preferences?.default_clarity_enhance ?? true
  );
  const [showFineTuning, setShowFineTuning] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [synthesizing, setSynthesizing] = useState(false);
  const [generatedAudioUrl, setGeneratedAudioUrl] = useState(null);
  const [generationStats, setGenerationStats] = useState(null);
  const [recentTakes, setRecentTakes] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const prefsSyncedRef = useRef(false);

  // Sync slider defaults from SQLite user_preferences once loaded
  useEffect(() => {
    if (!preferences || prefsSyncedRef.current) return;
    prefsSyncedRef.current = true;
    if (preferences.default_stability != null) setStability(preferences.default_stability);
    if (preferences.default_similarity_boost != null) {
      setSimilarityBoost(preferences.default_similarity_boost);
    }
    if (preferences.default_speed != null) setSpeed(preferences.default_speed);
    if (preferences.default_pitch_shift != null) setPitchShift(preferences.default_pitch_shift);
    if (preferences.default_clarity_enhance != null) {
      setClarityEnhance(Boolean(preferences.default_clarity_enhance));
    }
  }, [preferences]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
    };
  }, []);

  // Load user's trained voice models and recent DB speech history
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getVoiceProfiles().catch(() => ({ data: [] })),
      getHistory({ limit: 6 }).catch(() => ({ data: [] })),
    ]).then(([profRes, histRes]) => {
      if (cancelled) return;
      const profiles = profRes.data || [];
      const historyRows = histRes.data || [];
      setSavedProfiles(profiles);
      setRecentTakes(
        historyRows.map((h) => ({
          audioId: h.id,
          audioUrl: h.audioUrl,
          referenceAudioUrl: h.referenceAudioUrl,
          text: h.text,
          profileName: h.profileName || 'Cloned Voice',
          generationTime: h.generationTime,
          similarityScore: h.similarityScore,
          durationSec: h.durationSec,
          modelUsed: h.modelUsed,
          date: h.date,
        }))
      );
      setLoadingLists(false);

      if (!initialSelectedVoice) {
        if (profiles.length > 0) {
          const preferredId = preferences?.active_voice_id;
          const picked =
            (preferredId && profiles.find((p) => p.id === preferredId)) || profiles[0];
          setVoiceId(picked.id);
          setReferenceAudioUrl(
            picked.referenceAudioUrl || `${API_BASE_URL}/audio/voice-sample/${picked.id}`
          );
          setAudioMetrics(picked.snr_db ? { snr: picked.snr_db } : null);
          setProfileData({
            voiceId: picked.id,
            profileName: picked.profile_name,
            gender: picked.gender_est || 'male',
            pitchStats: { f0_mean: picked.pitch_mean || 135 },
            embeddingDimensions: picked.embeddingDimensions || 256,
            vocalType:
              picked.vocalType || (picked.gender_est === 'female' ? 'Soprano' : 'Baritone'),
            consistencyScore: picked.consistency_score,
            sampleCount: picked.sample_count,
            activeSpeechSec: picked.active_speech_sec,
            snrDb: picked.snr_db,
            embedding: [],
          });
        } else {
          setVoiceTab('clone');
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialSelectedVoice, preferences?.active_voice_id]);

  // Fetch full 256-dim embedding + spectral/training details from DB whenever active voiceId changes
  useEffect(() => {
    if (!voiceId) return;
    let cancelled = false;
    getVoiceProfileDetail(voiceId)
      .then((res) => {
        if (cancelled) return;
        const d = res.data;
        setProfileData((prev) => ({
          ...prev,
          voiceId: d.id,
          profileName: d.profile_name,
          gender: d.gender_est,
          pitchStats: d.pitchStats || { f0_mean: d.pitch_mean },
          spectralStats: d.spectralStats,
          trainingMetrics: d.trainingMetrics,
          linkedSamples: d.linkedSamples || [],
          tempo: d.tempo,
          sampleCount: d.sample_count,
          activeSpeechSec: d.active_speech_sec,
          snrDb: d.snr_db,
          consistencyScore: d.consistency_score,
          embedding: d.embedding || prev?.embedding || [],
          embeddingDimensions: d.embedding?.length || 256,
          vocalType: d.vocalType || d.pitchStats?.vocal_type || prev?.vocalType || 'Baritone',
        }));
        if (d.snr_db) setAudioMetrics({ snr: d.snr_db });
        if (d.referenceAudioUrl) setReferenceAudioUrl(d.referenceAudioUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [voiceId]);

  const reloadSavedProfiles = async () => {
    try {
      const res = await getVoiceProfiles();
      setSavedProfiles(res.data || []);
    } catch {
      // ignore refresh failure
    }
  };

  const runClonePipeline = async (files, customName, customDesc = '') => {
    if (!files || files.length === 0) return;
    setCloning(true);
    setCloneStage(1);
    setError('');
    setNotice('');

    try {
      const processedIds = [];
      let lastProcMetrics = null;

      for (let i = 0; i < files.length; i += 1) {
        setCloneStage(1);
        const upRes = await uploadAudio(files[i]);
        setCloneStage(2);
        const procRes = await processAudio(upRes.data.audioId);
        processedIds.push(procRes.data.processedAudioId);
        lastProcMetrics = procRes.data;
      }

      if (lastProcMetrics) {
        setAudioMetrics(lastProcMetrics);
      }

      setCloneStage(3);
      const fallbackName = files[0].name.replace(/\.[^/.]+$/, '') || 'My Cloned Voice';
      const finalName = (customName || '').trim() || fallbackName;
      const trainRes = await trainVoice({
        processedAudioIds: processedIds,
        profileName: finalName,
        description: customDesc.trim(),
      });

      const trained = trainRes.data;
      setVoiceId(trained.voiceId);
      setProfileData(trained);
      if (trained.referenceAudioUrl) {
        setReferenceAudioUrl(trained.referenceAudioUrl);
      }
      setQueuedFiles([]);
      setProfileNameInput('');
      setProfileDescInput('');
      setVoiceTab('voices');
      setNotice(`Voice "${trained.profileName}" trained and saved to SQLite database.`);
      setTimeout(() => setNotice(''), 4000);

      savePreferences({ active_voice_id: trained.voiceId });
      await reloadSavedProfiles();
      refreshUser();
    } catch (err) {
      console.error(err);
      setError(
        err.response?.data?.detail ||
          'Voice processing or training failed. Please check the audio clip and try again.'
      );
    } finally {
      setCloning(false);
      setCloneStage(0);
    }
  };

  const handleTogglePreview = (e, audioUrl) => {
    e.stopPropagation();
    if (!audioUrl) return;
    if (previewAudioRef.current && previewPlayingUrl === audioUrl) {
      if (isPreviewPlaying) {
        previewAudioRef.current.pause();
        setIsPreviewPlaying(false);
      } else {
        previewAudioRef.current.play().catch(() => setError('Unable to play preview audio'));
        setIsPreviewPlaying(true);
      }
      return;
    }

    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }

    const audio = new Audio(audioUrl);
    audio.onended = () => setIsPreviewPlaying(false);
    audio.onerror = () => {
      setIsPreviewPlaying(false);
      setError('Preview audio could not be loaded');
    };
    audio.play().catch(() => setError('Unable to play preview audio'));
    previewAudioRef.current = audio;
    setPreviewPlayingUrl(audioUrl);
    setIsPreviewPlaying(true);
  };

  const handleSelectProfile = (p) => {
    setError('');
    setVoiceId(p.id);
    setReferenceAudioUrl(p.referenceAudioUrl || `${API_BASE_URL}/audio/voice-sample/${p.id}`);
    setAudioMetrics(p.snr_db ? { snr: p.snr_db } : null);
    setProfileData({
      voiceId: p.id,
      profileName: p.profile_name,
      gender: p.gender_est || 'male',
      pitchStats: { f0_mean: p.pitch_mean || 135 },
      embeddingDimensions: p.embeddingDimensions || 256,
      vocalType: p.vocalType || (p.gender_est === 'female' ? 'Soprano' : 'Baritone'),
      consistencyScore: p.consistency_score,
      sampleCount: p.sample_count,
      activeSpeechSec: p.active_speech_sec,
      snrDb: p.snr_db,
      tempo: p.tempo,
      embedding: [],
    });
    savePreferences({ active_voice_id: p.id });
  };

  const handleAddFiles = (files) => {
    setQueuedFiles((prev) => {
      const next = [...prev, ...files].slice(0, 5);
      if (!profileNameInput && next.length > 0) {
        setProfileNameInput(next[0].name.replace(/\.[^/.]+$/, ''));
      }
      return next;
    });
  };

  const handleRemoveFile = (idx) => {
    setQueuedFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleGenerate = async (text) => {
    if (!text.trim() || !voiceId) return;
    setSynthesizing(true);
    setError('');

    try {
      const res = await generateSpeech(text, voiceId, {
        stability: Number(stability),
        similarityBoost: Number(similarityBoost),
        speed: Number(speed),
        pitchShift: Number(pitchShift),
        clarityEnhance: Boolean(clarityEnhance),
      });

      setGeneratedAudioUrl(res.data.audioUrl);
      if (res.data.referenceAudioUrl) {
        setReferenceAudioUrl(res.data.referenceAudioUrl);
      }
      setGenerationStats(res.data);

      setRecentTakes((prev) => [
        {
          audioId: res.data.audioId,
          audioUrl: res.data.audioUrl,
          referenceAudioUrl: res.data.referenceAudioUrl || referenceAudioUrl,
          text: text.trim(),
          profileName: res.data.profileName || profileData?.profileName || 'Cloned Voice',
          generationTime: res.data.generationTime,
          similarityScore: res.data.similarityScore,
          durationSec: res.data.durationSec,
          modelUsed: res.data.modelUsed,
          date: new Date().toISOString(),
        },
        ...prev.filter((item) => item.audioId !== res.data.audioId),
      ].slice(0, 6));

      refreshUser();
    } catch (err) {
      console.error(err);
      setError(
        err.response?.data?.detail ||
          'Speech generation failed. Please ensure your voice model is trained and try again.'
      );
    } finally {
      setSynthesizing(false);
    }
  };

  const handleSaveSynthesisDefaults = async () => {
    setSavingPrefs(true);
    setError('');
    const saved = await savePreferences({
      default_stability: Number(stability),
      default_similarity_boost: Number(similarityBoost),
      default_speed: Number(speed),
      default_pitch_shift: Number(pitchShift),
      default_clarity_enhance: Boolean(clarityEnhance),
      active_voice_id: voiceId || null,
    });
    setSavingPrefs(false);
    if (saved) {
      setNotice('Studio defaults saved to database!');
      setTimeout(() => setNotice(''), 3000);
    }
  };

  const applyTonePreset = (preset) => {
    setStability(preset.stability);
    setSimilarityBoost(preset.similarityBoost);
  };

  const resetSynthesisControls = () => {
    setStability(0.65);
    setSimilarityBoost(0.75);
    setSpeed(1.0);
    setPitchShift(0.0);
    setClarityEnhance(true);
  };

  const { bars: embeddingBars, l2Norm } = useMemo(
    () => buildEmbeddingBars(profileData?.embedding),
    [profileData?.embedding]
  );

  const consistencyPct =
    profileData?.trainingMetrics?.intra_speaker_consistency != null
      ? Math.round(profileData.trainingMetrics.intra_speaker_consistency * 100)
      : profileData?.consistencyScore
      ? Math.round(profileData.consistencyScore * 100)
      : null;

  const filteredProfiles = savedProfiles.filter(
    (p) =>
      (p.profile_name || '').toLowerCase().includes(voiceSearch.toLowerCase()) ||
      (p.vocalType || '').toLowerCase().includes(voiceSearch.toLowerCase()) ||
      (p.gender_est || '').toLowerCase().includes(voiceSearch.toLowerCase())
  );

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Light-First Hero Header + Database Telemetry Strip */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6 bg-gradient-to-r from-white via-sky-50/80 to-indigo-50/70 dark:from-dark-900/90 dark:via-dark-850/90 dark:to-dark-900/90">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-primary-500/15 dark:text-primary-300 dark:border-primary-500/30">
                Pocket-TTS Flow-LM &bull; WeSpeaker ResNet34-LM &bull; 24 kHz
              </span>
              {profileData && (
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 flex items-center gap-1">
                  <CheckCircle2 size={11} /> Active: {profileData.profileName}
                </span>
              )}
              <Link
                to="/records"
                className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30 flex items-center gap-1 transition-colors"
              >
                <Database size={10} /> SQLite Synced
              </Link>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Welcome back, {user?.name?.split(' ')[0] || 'Researcher'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-gray-400">
              Train few-shot neural voices on the left, compose personalized speech on the right — every record persisted in SQLite.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Link
              to="/voices"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-gray-200 bg-white hover:bg-sky-50 dark:bg-dark-850 dark:hover:bg-dark-750 border border-slate-200 dark:border-white/10 px-3.5 py-2 rounded-xl transition-colors shadow-sm"
            >
              <Library size={14} className="text-indigo-600 dark:text-primary-400" />
              <span>Voice Library</span>
            </Link>
            <Link
              to="/history"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-gray-200 bg-white hover:bg-sky-50 dark:bg-dark-850 dark:hover:bg-dark-750 border border-slate-200 dark:border-white/10 px-3.5 py-2 rounded-xl transition-colors shadow-sm"
            >
              <HistoryIcon size={14} className="text-sky-600 dark:text-cyan-400" />
              <span>Audio Vault</span>
            </Link>
            <Link
              to="/records"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-gray-200 bg-white hover:bg-sky-50 dark:bg-dark-850 dark:hover:bg-dark-750 border border-slate-200 dark:border-white/10 px-3.5 py-2 rounded-xl transition-colors shadow-sm"
            >
              <Database size={14} className="text-emerald-600 dark:text-emerald-400" />
              <span>DB Records</span>
            </Link>
            <ThemeToggle className="lg:hidden" compact />
          </div>
        </div>
      </div>

      {/* 4-Card Live SQLite Overview Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center justify-between bg-gradient-to-br from-white to-indigo-50/50 dark:from-dark-900/70 dark:to-dark-850/70">
          <div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block">
              Trained Voice Clones
            </span>
            <span className="text-2xl font-extrabold text-slate-900 dark:text-white">
              {stats?.profilesCount ?? savedProfiles.length}
            </span>
            <span className="text-[10px] text-indigo-600 dark:text-primary-400 font-semibold block mt-0.5">
              {stats?.samplesCount ?? 0} raw clips in DB
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-primary-500/15 text-indigo-600 dark:text-primary-400 flex items-center justify-center">
            <Mic size={20} />
          </div>
        </div>

        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center justify-between bg-gradient-to-br from-white to-sky-50/60 dark:from-dark-900/70 dark:to-dark-850/70">
          <div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block">
              Speech Generations
            </span>
            <span className="text-2xl font-extrabold text-slate-900 dark:text-white">
              {stats?.generationsCount ?? recentTakes.length}
            </span>
            <span className="text-[10px] text-sky-600 dark:text-cyan-400 font-semibold block mt-0.5">
              Avg latency: {stats?.avgLatencySec ? `${stats.avgLatencySec}s` : '—'}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-cyan-500/15 text-sky-600 dark:text-cyan-400 flex items-center justify-center">
            <Music size={20} />
          </div>
        </div>

        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center justify-between bg-gradient-to-br from-white to-emerald-50/60 dark:from-dark-900/70 dark:to-dark-850/70">
          <div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block">
              Mean Speaker Match
            </span>
            <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {stats?.avgSimilarityPct ? `${stats.avgSimilarityPct}%` : '—'}
            </span>
            <span className="text-[10px] text-slate-500 dark:text-gray-400 font-medium block mt-0.5">
              WeSpeaker 256-d Cosine
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Gauge size={20} />
          </div>
        </div>

        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex items-center justify-between bg-gradient-to-br from-white to-slate-50/50 dark:from-dark-900/70 dark:to-dark-850/70">
          <div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-gray-400 block">
              Session Health
            </span>
            <span className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-1">
              Active Session
            </span>
            <span className="text-[10px] text-slate-500 dark:text-gray-400 font-medium flex items-center gap-1 mt-1">
              <Monitor size={11} /> {stats?.activeSessionsCount ?? 1} active session{(stats?.activeSessionsCount ?? 1) > 1 ? 's' : ''}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Monitor size={20} />
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-4 rounded-2xl flex items-center gap-3 text-xs shadow-sm">
          <AlertCircle size={18} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 p-3.5 rounded-2xl flex items-center gap-2.5 text-xs shadow-sm">
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* SPLIT-PANE STUDIO WORKBENCH */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (5 cols): Voice Identity & Cloning Lab */}
        <div className="lg:col-span-5 space-y-5">
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                <Mic size={16} className="text-violet-600 dark:text-primary-400" />
                1. Voice Identity
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-gray-400">
                {voiceTab === 'voices' ? 'Pick a trained model' : 'Multi-clip training'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-dark-900/90 p-1 rounded-xl border border-slate-200 dark:border-white/5 text-xs">
              <button
                type="button"
                onClick={() => setVoiceTab('voices')}
                className={`py-2 px-2 rounded-lg font-semibold transition-all ${
                  voiceTab === 'voices'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white'
                }`}
              >
                My Voices ({savedProfiles.length})
              </button>
              <button
                type="button"
                onClick={() => setVoiceTab('clone')}
                className={`py-2 px-2 rounded-lg font-semibold transition-all ${
                  voiceTab === 'clone'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white'
                }`}
              >
                + Clone New
              </button>
            </div>

            {/* TAB 1: My Cloned Voices */}
            {voiceTab === 'voices' && (
              <div className="space-y-3">
                {savedProfiles.length > 3 && (
                  <div className="relative">
                    <Search
                      size={14}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-gray-500"
                    />
                    <input
                      type="text"
                      value={voiceSearch}
                      onChange={(e) => setVoiceSearch(e.target.value)}
                      placeholder="Filter trained voices..."
                      className="w-full bg-white dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    />
                  </div>
                )}

                {loadingLists ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-gray-400">
                    <Loader2 className="animate-spin mx-auto mb-2 text-violet-600 dark:text-primary-400" size={24} />
                    Loading trained models...
                  </div>
                ) : filteredProfiles.length === 0 ? (
                  <div className="bg-slate-50 dark:bg-dark-900/60 border border-slate-200 dark:border-white/5 rounded-xl p-6 text-center space-y-3">
                    <Mic size={28} className="mx-auto text-slate-400 dark:text-gray-600" />
                    <p className="text-xs text-slate-600 dark:text-gray-400">
                      {savedProfiles.length === 0
                        ? 'No trained voice clones yet. Upload or record your voice to train a new model.'
                        : 'No voice profiles match your search.'}
                    </p>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setVoiceTab('clone')}
                        className="text-xs bg-violet-600 hover:bg-violet-500 text-white font-semibold px-3 py-2 rounded-xl"
                      >
                        Clone Your Voice
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {filteredProfiles.map((p) => {
                      const selected = p.id === voiceId;
                      const refUrl =
                        p.referenceAudioUrl || `${API_BASE_URL}/audio/voice-sample/${p.id}`;
                      const isThisPlaying = isPreviewPlaying && previewPlayingUrl === refUrl;

                      return (
                        <div
                          key={p.id}
                          onClick={() => handleSelectProfile(p)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') handleSelectProfile(p);
                          }}
                          className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                            selected
                              ? 'bg-violet-50 dark:bg-primary-500/15 border-violet-400 dark:border-primary-500/60 shadow-sm'
                              : 'bg-white dark:bg-dark-900/70 border-slate-200 dark:border-white/10 hover:border-violet-300 dark:hover:border-white/25 hover:bg-slate-50 dark:hover:bg-dark-850'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                selected
                                  ? 'bg-violet-600 text-white'
                                  : 'bg-violet-100 dark:bg-dark-800 text-violet-600 dark:text-primary-400'
                              }`}
                            >
                              {selected ? <CheckCircle2 size={16} /> : <Mic size={16} />}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {p.profile_name || 'Cloned Voice'}
                              </p>
                              <p className="text-[10px] text-slate-500 dark:text-gray-400">
                                {p.vocalType || p.gender_est || 'Voice'} &bull;{' '}
                                {Math.round(p.pitch_mean || 135)} Hz &bull; {p.sample_count || 1}{' '}
                                clip{(p.sample_count || 1) > 1 ? 's' : ''}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => handleTogglePreview(e, refUrl)}
                            title="Play reference audio"
                            className={`p-2 rounded-lg text-xs shrink-0 transition-colors ${
                              isThisPlaying
                                ? 'bg-sky-100 text-sky-700 border border-sky-300 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/40'
                                : 'bg-slate-100 hover:bg-slate-200 dark:bg-dark-800 dark:hover:bg-dark-700 text-slate-600 dark:text-gray-300'
                            }`}
                          >
                            {isThisPlaying ? <Pause size={13} /> : <Play size={13} />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: Clone New Voice */}
            {voiceTab === 'clone' && (
              <div className="space-y-4">
                {cloning ? (
                  <div className="bg-violet-50 dark:bg-dark-900/80 border border-violet-200 dark:border-primary-500/30 rounded-2xl p-5 space-y-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-violet-100 dark:bg-primary-500/20 flex items-center justify-center text-violet-600 dark:text-primary-400">
                        <Loader2 className="animate-spin" size={20} />
                      </div>
                      <div>
                        <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                          Training Few-Shot Voice Model...
                        </h4>
                        <p className="text-[11px] text-slate-600 dark:text-gray-400">
                          {cloneStage === 1
                            ? 'Uploading audio clips...'
                            : cloneStage === 2
                            ? 'Denoising, VAD trimming & normalizing to 24 kHz...'
                            : 'Extracting 256-dim WeSpeaker & Mimi Flow-LM state...'}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[10px] font-semibold">
                      {[
                        { id: 1, label: '1. Upload' },
                        { id: 2, label: '2. 24kHz VAD' },
                        { id: 3, label: '3. Train Model' },
                      ].map((st) => (
                        <div
                          key={st.id}
                          className={`p-2 rounded-lg text-center border ${
                            cloneStage > st.id
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300'
                              : cloneStage === st.id
                              ? 'bg-violet-100 border-violet-300 text-violet-800 dark:bg-primary-500/20 dark:border-primary-500/40 dark:text-primary-300'
                              : 'bg-white border-slate-200 text-slate-400 dark:bg-dark-950/60 dark:border-white/5 dark:text-gray-500'
                          }`}
                        >
                          {st.label}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <VoiceUploader
                      selectedFiles={queuedFiles}
                      onAddFiles={handleAddFiles}
                      onRemoveFile={handleRemoveFile}
                      disabled={cloning}
                    />

                    {queuedFiles.length > 0 && (
                      <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-white/10">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 dark:text-gray-300 mb-1">
                            Voice Profile Name
                          </label>
                          <input
                            type="text"
                            value={profileNameInput}
                            onChange={(e) => setProfileNameInput(e.target.value)}
                            placeholder="e.g. Ashu Studio Voice"
                            maxLength={100}
                            className="w-full bg-white dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 dark:text-gray-300 mb-1">
                            Notes (Optional)
                          </label>
                          <input
                            type="text"
                            value={profileDescInput}
                            onChange={(e) => setProfileDescInput(e.target.value)}
                            placeholder="e.g. Quiet room mic recording"
                            maxLength={250}
                            className="w-full bg-white dark:bg-dark-900 border border-slate-300 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            runClonePipeline(queuedFiles, profileNameInput, profileDescInput)
                          }
                          disabled={cloning}
                          className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-violet-600 via-indigo-600 to-sky-600 hover:from-violet-500 hover:to-sky-500 text-white py-3 rounded-xl font-bold text-xs shadow-lg shadow-violet-500/25 transition-all"
                        >
                          <Wand2 size={16} />
                          Train Neural Voice ({queuedFiles.length} clip
                          {queuedFiles.length > 1 ? 's' : ''})
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Active Voice Telemetry & 256-dim Speaker Embedding Card */}
          {profileData && (
            <div className="glass-panel rounded-2xl p-5 space-y-3.5 border border-emerald-200 dark:border-emerald-500/20">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-bold text-xs uppercase tracking-wider">
                  <Cpu size={15} />
                  <span>Speaker Telemetry</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAcousticsDetail((v) => !v)}
                  className="text-[11px] text-slate-500 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white flex items-center gap-1"
                >
                  {showAcousticsDetail ? 'Less' : 'Details'}
                  {showAcousticsDetail ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="bg-slate-50 dark:bg-dark-900/80 p-2.5 rounded-xl border border-slate-200 dark:border-white/5">
                  <span className="text-slate-500 dark:text-gray-400 block text-[10px]">Mean F0 Pitch</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {Math.round(profileData?.pitchStats?.f0_mean || 135)} Hz
                  </span>
                </div>
                <div className="bg-slate-50 dark:bg-dark-900/80 p-2.5 rounded-xl border border-slate-200 dark:border-white/5">
                  <span className="text-slate-500 dark:text-gray-400 block text-[10px]">Vocal Register</span>
                  <span className="font-bold text-slate-900 dark:text-white capitalize">
                    {profileData?.vocalType || profileData?.gender || 'Baritone'}
                  </span>
                </div>
                <div className="bg-slate-50 dark:bg-dark-900/80 p-2.5 rounded-xl border border-slate-200 dark:border-white/5">
                  <span className="text-slate-500 dark:text-gray-400 block text-[10px]">
                    {consistencyPct != null ? 'Consistency' : 'Signal SNR'}
                  </span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    {consistencyPct != null
                      ? `${consistencyPct}%`
                      : `${audioMetrics?.snr ?? profileData?.snrDb ?? '—'} dB`}
                  </span>
                </div>
                <div className="bg-slate-50 dark:bg-dark-900/80 p-2.5 rounded-xl border border-slate-200 dark:border-white/5">
                  <span className="text-slate-500 dark:text-gray-400 block text-[10px]">Embedding</span>
                  <span className="font-bold text-violet-600 dark:text-primary-400">
                    {profileData?.embeddingDimensions || 256}-dim L2
                  </span>
                </div>
              </div>

              {showAcousticsDetail && (
                <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-white/5">
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div className="bg-slate-50 dark:bg-dark-950/60 p-2 rounded-lg border border-slate-200/70 dark:border-white/5">
                      <span className="text-slate-500 dark:text-gray-500 block text-[10px]">Active Speech</span>
                      <span className="text-slate-800 dark:text-gray-200 font-semibold">
                        {profileData?.activeSpeechSec ?? profileData?.active_speech_sec ?? '—'}s
                      </span>
                    </div>
                    <div className="bg-slate-50 dark:bg-dark-950/60 p-2 rounded-lg border border-slate-200/70 dark:border-white/5">
                      <span className="text-slate-500 dark:text-gray-500 block text-[10px]">SNR</span>
                      <span className="text-slate-800 dark:text-gray-200 font-semibold">
                        {audioMetrics?.snr ?? profileData?.snrDb ?? '—'} dB
                      </span>
                    </div>
                    <div className="bg-slate-50 dark:bg-dark-950/60 p-2 rounded-lg border border-slate-200/70 dark:border-white/5">
                      <span className="text-slate-500 dark:text-gray-500 block text-[10px]">Training Loss</span>
                      <span className="text-slate-800 dark:text-gray-200 font-semibold">
                        {profileData?.trainingMetrics?.final_loss != null
                          ? profileData.trainingMetrics.final_loss.toFixed(3)
                          : '—'}
                      </span>
                    </div>
                  </div>
                  {profileData?.linkedSamples?.length > 0 && (
                    <div className="text-[10px] text-slate-500 dark:text-gray-400">
                      DB Training Clips:{' '}
                      <span className="font-semibold text-slate-700 dark:text-gray-300">
                        {profileData.linkedSamples.map((s) => s.originalName || 'clip').join(', ')}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="pt-2 border-t border-slate-200 dark:border-white/10">
                <div className="flex justify-between items-center text-[10px] text-slate-500 dark:text-gray-400 mb-1.5 font-mono">
                  <span>{profileData?.embeddingDimensions || 256}-DIM EMBEDDING SPECTRUM</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                    {l2Norm != null ? `L2 = ${l2Norm.toFixed(3)}` : 'Active'}
                  </span>
                </div>
                <div className="flex items-end gap-[2px] h-7 bg-slate-100 dark:bg-dark-950/70 p-1 rounded-lg border border-slate-200 dark:border-white/5">
                  {embeddingBars.length > 0 ? (
                    embeddingBars.map((bar, idx) => (
                      <div
                        key={idx}
                        className="flex-1 bg-gradient-to-t from-emerald-500 to-sky-400 rounded-sm opacity-85 hover:opacity-100 transition-opacity"
                        style={{ height: `${bar.height}%` }}
                        title={`Dims ${bar.dimStart}-${bar.dimEnd}: ${bar.value.toFixed(4)}`}
                      />
                    ))
                  ) : (
                    <div className="w-full text-center text-[10px] text-slate-400 dark:text-gray-500 self-center">
                      Loading embedding vector...
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN (7 cols): Speech Synthesis & Acoustic Output */}
        <div className="lg:col-span-7 space-y-5">
          <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                <Sparkles size={16} className="text-sky-600 dark:text-cyan-400" />
                2. Speech Synthesis Composer
              </h3>
              {!voiceId && (
                <span className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 px-2.5 py-1 rounded-lg">
                  Select or clone a voice on the left first
                </span>
              )}
            </div>

            <TextInput
              value={scriptText}
              onChange={setScriptText}
              onGenerate={handleGenerate}
              isProcessing={synthesizing}
              disabled={!voiceId || cloning}
              disabledReason="Select a trained voice or clone one on the left panel first"
            />

            {/* Neural Conditioning Controls */}
            <div className="bg-slate-50/90 dark:bg-dark-900/70 border border-slate-200 dark:border-white/10 rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-800 dark:text-white font-bold text-xs uppercase tracking-wider">
                  <Volume2 size={15} className="text-violet-600 dark:text-primary-400" />
                  <span>Voice Conditioning Controls</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleSaveSynthesisDefaults}
                    disabled={savingPrefs}
                    className="text-[11px] text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1 font-semibold"
                    title="Persist slider settings to SQLite database"
                  >
                    <Save size={11} /> {savingPrefs ? 'Saving...' : 'Save Defaults'}
                  </button>
                  <button
                    type="button"
                    onClick={resetSynthesisControls}
                    className="text-[11px] text-slate-500 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white flex items-center gap-1"
                  >
                    <RotateCcw size={11} /> Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFineTuning((v) => !v)}
                    className="text-xs text-violet-600 dark:text-primary-400 hover:underline flex items-center gap-1 font-semibold"
                  >
                    <Sliders size={13} /> {showFineTuning ? 'Hide Fine-Tuning' : 'Speed & Pitch'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {TONE_PRESETS.map((tp) => {
                  const isActive =
                    Math.abs(stability - tp.stability) < 0.01 &&
                    Math.abs(similarityBoost - tp.similarityBoost) < 0.01;
                  return (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() => applyTonePreset(tp)}
                      className={`text-[11px] px-2.5 py-1 rounded-lg border font-semibold transition-all ${
                        isActive
                          ? 'bg-violet-100 text-violet-700 border-violet-300 dark:bg-primary-500/20 dark:text-primary-300 dark:border-primary-500/40'
                          : 'bg-white dark:bg-dark-850 text-slate-600 dark:text-gray-400 border-slate-200 dark:border-white/10 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tp.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex justify-between text-xs text-slate-700 dark:text-gray-300 mb-1">
                    <span>Prosody Stability</span>
                    <span className="text-violet-600 dark:text-primary-400 font-bold">
                      {Math.round(stability * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={stability}
                    onChange={(e) => setStability(parseFloat(e.target.value))}
                    className="w-full accent-violet-600 dark:accent-primary-500 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs text-slate-700 dark:text-gray-300 mb-1">
                    <span>Speaker Similarity Boost</span>
                    <span className="text-sky-600 dark:text-cyan-400 font-bold">
                      {Math.round(similarityBoost * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={similarityBoost}
                    onChange={(e) => setSimilarityBoost(parseFloat(e.target.value))}
                    className="w-full accent-sky-600 dark:accent-cyan-500 cursor-pointer"
                  />
                </div>
              </div>

              {showFineTuning && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200 dark:border-white/10 items-center animate-in fade-in">
                  <div>
                    <div className="flex justify-between text-xs text-slate-700 dark:text-gray-300 mb-1">
                      <span>Speaking Speed</span>
                      <span className="text-violet-600 dark:text-primary-400 font-bold">{speed.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min="0.7"
                      max="1.4"
                      step="0.05"
                      value={speed}
                      onChange={(e) => setSpeed(parseFloat(e.target.value))}
                      className="w-full accent-violet-600 dark:accent-primary-500 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-slate-700 dark:text-gray-300 mb-1">
                      <span>Pitch Shift</span>
                      <span className="text-violet-600 dark:text-primary-400 font-bold">
                        {pitchShift > 0 ? `+${pitchShift.toFixed(1)}` : pitchShift.toFixed(1)} st
                      </span>
                    </div>
                    <input
                      type="range"
                      min="-6"
                      max="6"
                      step="0.5"
                      value={pitchShift}
                      onChange={(e) => setPitchShift(parseFloat(e.target.value))}
                      className="w-full accent-violet-600 dark:accent-primary-500 cursor-pointer"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clarityEnhance}
                      onChange={(e) => setClarityEnhance(e.target.checked)}
                      className="rounded border-slate-300 dark:border-white/20 accent-violet-600"
                    />
                    <span>60 Hz Clarity Filter</span>
                  </label>
                </div>
              )}
            </div>
          </div>

          {synthesizing && (
            <div className="glass-panel border border-sky-200 dark:border-cyan-500/30 rounded-2xl p-8 text-center space-y-3 animate-in fade-in">
              <div className="relative inline-flex items-center justify-center">
                <div className="w-16 h-16 rounded-full border-4 border-sky-200 dark:border-cyan-500/20 border-t-sky-600 dark:border-t-cyan-500 animate-spin" />
                <Sparkles size={22} className="absolute text-sky-600 dark:text-cyan-400 animate-pulse" />
              </div>
              <h4 className="text-base font-bold text-slate-900 dark:text-white">
                Synthesizing with {profileData?.profileName || 'Active Voice'}...
              </h4>
              <p className="text-xs text-slate-500 dark:text-gray-400 max-w-md mx-auto">
                Running Pocket-TTS Flow-LM latent sampling, Mimi 24 kHz decoding, and WeSpeaker cosine verification.
              </p>
            </div>
          )}

          {!synthesizing && generatedAudioUrl && (
            <div className="space-y-4 animate-in fade-in">
              <div className="glass-panel border border-emerald-200 dark:border-emerald-500/20 p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                    <CheckCircle2 size={18} />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                      Cloned Speech Output Ready
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-gray-400">
                      {generationStats?.modelUsed || 'Pocket-TTS Flow-LM'}
                      {generationStats?.durationSec ? ` • ${generationStats.durationSec}s` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-xl bg-violet-100 dark:bg-primary-500/15 text-violet-700 dark:text-primary-300 font-bold border border-violet-200 dark:border-primary-500/30">
                    <Zap size={12} /> {generationStats?.generationTime ?? 0}s
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-xl bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-bold border border-emerald-200 dark:border-emerald-500/30">
                    <Gauge size={12} /> {Math.round((generationStats?.similarityScore ?? 0) * 100)}%
                    match
                  </span>
                </div>
              </div>

              <AudioPlayer
                audioUrl={generatedAudioUrl}
                referenceAudioUrl={referenceAudioUrl}
              />
            </div>
          )}

          {recentTakes.length > 0 && (
            <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Database size={14} className="text-indigo-600 dark:text-primary-400" />
                  <span className="text-xs font-bold text-slate-800 dark:text-gray-200 uppercase tracking-wider">
                    Recent SQLite Speech Takes ({recentTakes.length})
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  <Link
                    to="/history"
                    className="text-indigo-600 dark:text-primary-400 font-semibold hover:underline"
                  >
                    Open Audio Vault &rarr;
                  </Link>
                  <Link
                    to="/records"
                    className="text-sky-600 dark:text-cyan-400 font-semibold hover:underline"
                  >
                    All DB Records &rarr;
                  </Link>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {recentTakes.map((take) => {
                  const active = take.audioUrl === generatedAudioUrl;
                  return (
                    <div
                      key={take.audioId}
                      className={`p-3 rounded-xl border text-xs flex flex-col justify-between gap-2 transition-all ${
                        active
                          ? 'bg-indigo-50/80 dark:bg-primary-500/10 border-indigo-300 dark:border-primary-500/40'
                          : 'bg-slate-50/90 dark:bg-dark-900/70 border-slate-200 dark:border-white/5'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="font-bold text-slate-800 dark:text-white truncate">
                          {take.profileName}
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
                          {Math.round((take.similarityScore ?? 0) * 100)}% match
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-gray-300 line-clamp-2 italic text-[11px]">
                        &ldquo;{take.text}&rdquo;
                      </p>
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="text-slate-500 dark:text-gray-400">
                          {take.generationTime ?? 0}s &bull; {take.durationSec ? `${take.durationSec}s audio` : 'WAV'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setScriptText(take.text)}
                            className="text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white px-2 py-0.5 rounded bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10"
                          >
                            Reuse
                          </button>
                          <a
                            href={`${take.audioUrl}${take.audioUrl?.includes('?') ? '&' : '?'}download=1`}
                            download={`vocalclone_${take.audioId?.slice(0, 8) || 'audio'}.wav`}
                            className="text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white p-1 rounded bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10"
                            title="Download WAV"
                          >
                            <Download size={11} />
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setGeneratedAudioUrl(take.audioUrl);
                              setReferenceAudioUrl(take.referenceAudioUrl);
                              setGenerationStats(take);
                            }}
                            className="text-indigo-700 dark:text-primary-300 hover:underline px-2 py-0.5 rounded bg-indigo-100 dark:bg-primary-500/20 font-semibold"
                          >
                            Play
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
