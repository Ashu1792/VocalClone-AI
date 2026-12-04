import { useState, useRef, useEffect, useMemo } from 'react';
import { useDropzone } from 'react-dropzone';
import {
  UploadCloud,
  FileAudio,
  X,
  Mic,
  Square,
  Radio,
  AlertCircle,
  Plus,
} from 'lucide-react';

const MAX_FILES = 5;

export default function VoiceUploader({
  selectedFiles = [],
  onAddFiles,
  onRemoveFile,
  disabled = false,
}) {
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const timerRef = useRef(null);
  const [micVisualizerBars, setMicVisualizerBars] = useState([
    15, 30, 60, 45, 80, 50, 70, 35, 90, 40, 20, 55, 75, 30,
  ]);

  const previewUrls = useMemo(
    () => selectedFiles.map((f) => URL.createObjectURL(f)),
    [selectedFiles]
  );

  useEffect(() => {
    return () => {
      previewUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [previewUrls]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  useEffect(() => {
    let animInterval = null;
    if (isRecording) {
      animInterval = setInterval(() => {
        setMicVisualizerBars(
          Array.from({ length: 14 }, () => Math.floor(Math.random() * 75) + 20)
        );
      }, 120);
    }
    return () => {
      if (animInterval) clearInterval(animInterval);
    };
  }, [isRecording]);

  const handleIncomingFiles = (incoming) => {
    if (!incoming || incoming.length === 0) return;
    const remaining = Math.max(0, MAX_FILES - selectedFiles.length);
    if (remaining === 0) {
      setUploadError(`Maximum ${MAX_FILES} voice clips per training session.`);
      return;
    }
    setUploadError('');
    onAddFiles(incoming.slice(0, remaining));
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: { 'audio/*': ['.mp3', '.wav', '.m4a', '.ogg', '.webm', '.flac'] },
    maxFiles: MAX_FILES,
    maxSize: 25 * 1024 * 1024,
    disabled: disabled || selectedFiles.length >= MAX_FILES,
    onDrop: (files) => handleIncomingFiles(files),
    onDropRejected: () => {
      setUploadError('Unsupported audio format or file exceeds 25 MB limit.');
    },
  });

  const startRecording = async () => {
    setUploadError('');
    if (selectedFiles.length >= MAX_FILES) {
      setUploadError(`Maximum ${MAX_FILES} voice clips per training session.`);
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setUploadError('Microphone recording is not supported in this browser context.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setUploadError('MediaRecorder API is unavailable in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('wav') ? 'wav' : 'webm';
        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
        const recordedFile = new File([audioBlob], `mic_recording_${Date.now()}.${ext}`, {
          type: mimeType,
        });
        handleIncomingFiles([recordedFile]);
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      };

      recorder.start(200);
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      setUploadError('Could not access microphone: ' + (err?.message || 'Permission denied'));
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  return (
    <div className="space-y-3">
      {uploadError && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 p-3 rounded-xl text-xs flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      {selectedFiles.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-gray-400">
            <span className="font-semibold text-slate-700 dark:text-gray-300">
              Queued Audio Clips ({selectedFiles.length}/{MAX_FILES})
            </span>
            <span>Add multiple clips for stronger speaker consistency</span>
          </div>
          {selectedFiles.map((file, idx) => (
            <div
              key={`${file.name}-${idx}`}
              className="bg-slate-50 dark:bg-dark-900/90 border border-violet-200 dark:border-primary-500/30 rounded-xl p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 bg-gradient-to-tr from-violet-600 to-sky-500 rounded-lg flex items-center justify-center text-white shrink-0">
                    <FileAudio size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-slate-900 dark:text-white font-semibold text-xs truncate">{file.name}</p>
                    <p className="text-[10px] text-slate-500 dark:text-gray-400">
                      {(file.size / 1024 / 1024).toFixed(2)} MB &bull; Ready to preprocess
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveFile(idx)}
                  disabled={disabled}
                  className="w-7 h-7 rounded-lg bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 hover:bg-red-50 dark:hover:bg-red-500/20 text-slate-400 hover:text-red-600 dark:text-gray-400 dark:hover:text-red-400 flex items-center justify-center transition-colors shrink-0 disabled:opacity-50"
                  title="Remove clip"
                >
                  <X size={15} />
                </button>
              </div>
              {previewUrls[idx] && (
                <audio controls src={previewUrls[idx]} className="w-full h-8 rounded-lg" />
              )}
            </div>
          ))}
        </div>
      )}

      {isRecording && (
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 rounded-2xl p-4 flex flex-col items-center justify-center space-y-3 animate-in fade-in">
          <div className="flex items-center gap-2 text-red-600 dark:text-red-400 text-xs font-bold uppercase tracking-wider">
            <Radio size={15} className="animate-pulse" /> Recording Audio ({recordingSeconds}s)
          </div>

          <div className="flex items-end gap-1.5 h-10 my-1">
            {micVisualizerBars.map((h, i) => (
              <div
                key={i}
                className="w-1.5 bg-gradient-to-t from-red-600 to-rose-400 rounded-full transition-all duration-100"
                style={{ height: `${h}%` }}
              />
            ))}
          </div>

          <p className="text-[11px] text-slate-600 dark:text-gray-400">
            Speak naturally for 5–10 seconds in a quiet environment
          </p>

          <button
            type="button"
            onClick={stopRecording}
            className="flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold px-4 py-2 rounded-xl shadow-md transition-all"
          >
            <Square size={13} /> Stop &amp; Save Clip
          </button>
        </div>
      )}

      {!isRecording && selectedFiles.length < MAX_FILES && (
        <div
          {...getRootProps()}
          className={`border-2 border-dashed rounded-2xl text-center cursor-pointer transition-all bg-slate-50/70 dark:bg-dark-900/50 ${
            selectedFiles.length > 0 ? 'p-4' : 'p-6'
          } ${
            isDragActive
              ? 'border-violet-500 bg-violet-50 dark:bg-primary-500/10 scale-[1.01]'
              : 'border-slate-300 dark:border-white/10 hover:border-violet-400 dark:hover:border-primary-500/50 hover:bg-violet-50/40 dark:hover:bg-dark-800/40'
          } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
        >
          <input {...getInputProps()} />
          {selectedFiles.length > 0 ? (
            <div className="flex items-center justify-center gap-2 text-xs text-slate-700 dark:text-gray-300 font-semibold">
              <Plus size={15} className="text-violet-600 dark:text-primary-400" />
              <span>Add another audio sample ({MAX_FILES - selectedFiles.length} slots left)</span>
            </div>
          ) : (
            <>
              <div className="w-12 h-12 mx-auto mb-2.5 rounded-2xl bg-gradient-to-tr from-violet-100 to-sky-100 dark:from-primary-600/20 dark:to-cyan-500/20 border border-violet-200 dark:border-primary-500/30 flex items-center justify-center text-violet-600 dark:text-primary-400">
                <UploadCloud size={24} />
              </div>
              {isDragActive ? (
                <p className="text-violet-600 dark:text-primary-400 font-bold text-xs">
                  Drop voice files right here...
                </p>
              ) : (
                <>
                  <p className="text-slate-900 dark:text-white font-bold text-xs mb-1">
                    Drag &amp; drop voice samples, or{' '}
                    <span className="text-violet-600 dark:text-primary-400 underline underline-offset-2">
                      browse files
                    </span>
                  </p>
                  <p className="text-slate-500 dark:text-gray-400 text-[11px]">
                    WAV, MP3, M4A, OGG, WebM, FLAC &bull; 5–12s total active speech recommended
                  </p>
                </>
              )}
            </>
          )}
        </div>
      )}

      {!isRecording && selectedFiles.length < MAX_FILES && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={startRecording}
            disabled={disabled}
            className="flex items-center justify-center gap-1.5 bg-white hover:bg-slate-100 dark:bg-dark-850 dark:hover:bg-dark-750 text-slate-700 dark:text-gray-200 text-xs font-semibold px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 hover:border-violet-400 dark:hover:border-primary-500/40 transition-all disabled:opacity-50 shadow-sm"
          >
            <Mic size={15} className="text-violet-600 dark:text-primary-400" /> Record Mic
          </button>
        </div>
      )}
    </div>
  );
}
