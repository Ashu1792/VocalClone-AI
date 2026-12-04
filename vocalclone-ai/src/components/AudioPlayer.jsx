import { useState, useRef, useEffect } from 'react';
import {
  Play,
  Pause,
  Download,
  RotateCcw,
  Check,
  Copy,
  AlertCircle,
} from 'lucide-react';

export default function AudioPlayer({ audioUrl, referenceAudioUrl, onSynthesizeAnother, onReset }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [currentTrack, setCurrentTrack] = useState('cloned');
  const [copied, setCopied] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [waveBars, setWaveBars] = useState([
    24, 48, 76, 36, 88, 62, 42, 84, 34, 72, 52, 92, 38, 66, 44, 78, 56, 30, 82, 46, 68, 36, 74, 40,
  ]);
  const audioRef = useRef(null);

  const activeUrl =
    currentTrack === 'reference' && referenceAudioUrl ? referenceAudioUrl : audioUrl;
  const downloadUrl = audioUrl
    ? `${audioUrl}${audioUrl.includes('?') ? '&' : '?'}download=1`
    : '#';

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.load();
      setIsPlaying(false);
      setProgress(0);
      setCurrentTime(0);
      setDuration(0);
      setAudioError('');
    }
  }, [activeUrl]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed, activeUrl]);

  useEffect(() => {
    let interval = null;
    if (isPlaying) {
      interval = setInterval(() => {
        setWaveBars(
          Array.from({ length: 24 }, () => Math.floor(Math.random() * 78) + 18)
        );
      }, 110);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isPlaying]);

  const togglePlay = () => {
    if (!audioRef.current) return;
    setAudioError('');
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          setIsPlaying(false);
          setAudioError('Unable to play audio stream. Try downloading the WAV file.');
        });
    }
  };

  const handleTimeUpdate = () => {
    if (!audioRef.current) return;
    setCurrentTime(audioRef.current.currentTime);
    setProgress((audioRef.current.currentTime / (audioRef.current.duration || 1)) * 100);
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration || 0);
      audioRef.current.playbackRate = playbackSpeed;
    }
  };

  const handleSeek = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    if (audioRef.current && audioRef.current.duration) {
      audioRef.current.currentTime = percent * audioRef.current.duration;
    }
  };

  const changeSpeed = (spd) => {
    setPlaybackSpeed(spd);
    if (audioRef.current) {
      audioRef.current.playbackRate = spd;
    }
  };

  const formatTime = (s) => {
    if (!s || Number.isNaN(s)) return '0:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const handleCopyLink = () => {
    if (!audioUrl) return;
    navigator.clipboard.writeText(audioUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4 shadow-xl">
      <audio
        ref={audioRef}
        src={activeUrl}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={() => setIsPlaying(false)}
        onError={() => {
          setIsPlaying(false);
          setAudioError('Audio file could not be loaded.');
        }}
      />

      {audioError && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-2.5 rounded-xl flex items-center gap-2 text-xs">
          <AlertCircle size={14} className="shrink-0" />
          <span>{audioError}</span>
        </div>
      )}

      {referenceAudioUrl && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100/90 dark:bg-dark-900/80 p-2 rounded-xl border border-slate-200 dark:border-white/5">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-gray-400 pl-2">
            A/B Comparison:
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCurrentTrack('cloned')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                currentTrack === 'cloned'
                  ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white'
              }`}
            >
              Synthesized Speech
            </button>
            <button
              type="button"
              onClick={() => setCurrentTrack('reference')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                currentTrack === 'reference'
                  ? 'bg-gradient-to-r from-sky-600 to-cyan-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white'
              }`}
            >
              Reference Voice
            </button>
          </div>
        </div>
      )}

      <div className="bg-slate-100 dark:bg-dark-900/80 rounded-xl p-3.5 border border-slate-200 dark:border-white/5 flex items-center justify-center gap-1 h-16 overflow-hidden">
        {waveBars.map((height, i) => (
          <div
            key={i}
            className={`w-1.5 rounded-full transition-all duration-100 ${
              isPlaying
                ? currentTrack === 'reference'
                  ? 'bg-gradient-to-t from-sky-600 to-cyan-400'
                  : 'bg-gradient-to-t from-violet-600 to-sky-400'
                : 'bg-slate-300 dark:bg-dark-700'
            }`}
            style={{ height: `${isPlaying ? height : Math.max(18, Math.round(height * 0.35))}%` }}
          />
        ))}
      </div>

      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
          className="w-12 h-12 flex items-center justify-center bg-gradient-to-tr from-violet-600 via-indigo-600 to-sky-500 hover:from-violet-500 hover:to-sky-400 rounded-2xl text-white shadow-md shadow-violet-500/25 transition-all shrink-0 active:scale-95"
        >
          {isPlaying ? <Pause size={22} /> : <Play size={22} className="ml-0.5" />}
        </button>

        <div className="flex-1 space-y-1.5">
          <div
            className="w-full h-2.5 bg-slate-200 dark:bg-dark-900 rounded-full cursor-pointer relative overflow-hidden"
            onClick={handleSeek}
          >
            <div
              className="h-full bg-gradient-to-r from-violet-600 to-sky-500 rounded-full transition-all duration-75"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-slate-500 dark:text-gray-400 font-mono">
            <span>{formatTime(currentTime)}</span>
            <span className="text-slate-400 dark:text-gray-500">
              {currentTrack === 'reference' ? 'Reference Clip' : 'Cloned Output'}
            </span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-white/10 text-xs">
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-dark-900/60 p-1 rounded-xl border border-slate-200 dark:border-white/5">
          <span className="text-slate-500 dark:text-gray-500 text-[10px] px-2 font-medium">Speed:</span>
          {[0.8, 1.0, 1.25, 1.5].map((spd) => (
            <button
              type="button"
              key={spd}
              onClick={() => changeSpeed(spd)}
              className={`px-2 py-1 rounded-lg font-bold text-[11px] transition-all ${
                playbackSpeed === spd
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white'
              }`}
            >
              {spd}x
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyLink}
            className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-dark-750 dark:hover:bg-dark-700 text-slate-700 dark:text-gray-300 px-3 py-2 rounded-xl font-semibold transition-colors"
            title="Copy Audio URL"
          >
            {copied ? <Check size={14} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={14} />}
            <span>{copied ? 'Copied!' : 'Copy Link'}</span>
          </button>

          <a
            href={downloadUrl}
            download="vocalclone_output.wav"
            className="flex items-center gap-1.5 bg-violet-50 hover:bg-violet-100 dark:bg-primary-500/20 dark:hover:bg-primary-500/30 text-violet-700 dark:text-primary-300 border border-violet-200 dark:border-primary-500/40 px-3.5 py-2 rounded-xl font-bold transition-all"
          >
            <Download size={14} />
            <span>Export WAV</span>
          </a>
        </div>
      </div>

      {(onSynthesizeAnother || onReset) && (
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          {onSynthesizeAnother && (
            <button
              type="button"
              onClick={onSynthesizeAnother}
              className="flex-1 flex items-center justify-center gap-2 bg-violet-50 hover:bg-violet-100 dark:bg-primary-500/15 dark:hover:bg-primary-500/25 text-violet-700 dark:text-primary-300 py-2.5 rounded-xl font-semibold text-xs border border-violet-200 dark:border-primary-500/30 transition-all"
            >
              <RotateCcw size={14} /> Synthesize Another Text
            </button>
          )}
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="flex-1 flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 dark:bg-dark-900 dark:hover:bg-dark-750 text-slate-700 dark:text-gray-300 py-2.5 rounded-xl font-semibold text-xs border border-slate-200 dark:border-white/5 transition-all"
            >
              <RotateCcw size={14} /> Reset Session
            </button>
          )}
        </div>
      )}
    </div>
  );
}
