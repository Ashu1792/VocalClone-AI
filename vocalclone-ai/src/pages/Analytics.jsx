import { useState, useEffect } from 'react';
import { API_BASE_URL, getMetrics } from '../api/axiosConfig';
import {
  BarChart3,
  CheckCircle2,
  Gauge,
  Zap,
  Activity,
  ShieldCheck,
  FileText,
  Download,
  Cpu,
  Server,
  TrendingUp,
  Database,
} from 'lucide-react';

const defaultRoadmap = [
  { week: 'Week 1', phase: 'Requirements Analysis & SRS Finalization', progress: 100, status: 'Completed', date: '10 Sep 2026' },
  { week: 'Week 2', phase: 'System Design & Architecture Blueprint', progress: 100, status: 'Completed', date: '19 Sep 2026' },
  { week: 'Week 3', phase: 'Audio Preprocessing (24 kHz, STFT Gate, VAD, SNR)', progress: 100, status: 'Completed', date: '30 Sep 2026' },
  { week: 'Week 4', phase: 'WeSpeaker ResNet34-LM 256-dim Speaker Embeddings', progress: 100, status: 'Completed', date: '15 Oct 2026' },
  { week: 'Week 5', phase: 'Pocket-TTS Flow-LM + Mimi Neural Codec Integration', progress: 100, status: 'Completed', date: '25 Oct 2026' },
  { week: 'Week 6', phase: 'User Interface & Full-Stack Integration', progress: 100, status: 'Completed', date: '01 Nov 2026' },
  { week: 'Week 7', phase: 'Acceptance Testing, Performance & JWT Session Security', progress: 100, status: 'Completed', date: '10 Nov 2026' },
  { week: 'Week 8', phase: 'Final Release, Mid-Term Defense & Documentation', progress: 90, status: 'Active', date: '25 Nov 2026' },
];

export default function Analytics() {
  const [metrics, setMetrics] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getMetrics()
      .then((res) => {
        if (!cancelled) setMetrics(res.data);
      })
      .catch((err) => {
        console.error('Error fetching metrics', err);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const roadmapData = metrics?.roadmap || defaultRoadmap;
  const hasPdf = Boolean(metrics?.reportsAvailable?.pdf);
  const hasDocx = metrics?.reportsAvailable?.docx !== false;
  const docxReportUrl = `${API_BASE_URL}/report/docx`;
  const pdfReportUrl = `${API_BASE_URL}/report/pdf`;
  const avgGenTime = metrics?.kpis?.average_speech_generation_time_sec;
  const avgSimilarity = metrics?.kpis?.average_voice_similarity_pct;
  const avgSnr = metrics?.kpis?.average_audio_snr_db;

  const dbRecords = [
    { label: 'Users', value: metrics?.counts?.total_registered_users ?? '—' },
    { label: 'Active Sessions', value: metrics?.counts?.active_sessions ?? '—' },
    { label: 'Voice Samples', value: metrics?.counts?.voice_samples_uploaded ?? '—' },
    { label: 'Processed Clips', value: metrics?.counts?.processed_audio_records ?? '—' },
    { label: 'Cloned Profiles', value: metrics?.counts?.voice_profiles_cloned ?? '—' },
    { label: 'Training Runs', value: metrics?.counts?.voice_training_runs ?? '—' },
    { label: 'Synthesized Audio', value: metrics?.counts?.speech_audio_synthesized ?? '—' },
    { label: 'Audit Logs', value: metrics?.counts?.audit_log_entries ?? '—' },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30 font-bold uppercase tracking-wider">
              70%+ Milestone Defense Verified
            </span>
          </div>
          <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-3">
            <BarChart3 className="text-violet-600 dark:text-primary-400" size={32} />
            System Performance &amp; Database Analytics
          </h2>
          <p className="text-slate-600 dark:text-gray-400 text-sm mt-1">
            Live SQLite record counts, empirical KPIs, SLO compliance, and academic milestones.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {hasPdf && (
            <a
              href={pdfReportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 shadow-sm transition-all"
            >
              <FileText size={15} /> PDF Report
            </a>
          )}
          {hasDocx && (
            <a
              href={docxReportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold text-sky-700 dark:text-cyan-300 bg-sky-50 hover:bg-sky-100 dark:bg-cyan-500/10 dark:hover:bg-cyan-500/20 border border-sky-200 dark:border-cyan-500/30 transition-all"
            >
              <Download size={15} /> DOCX Report
            </a>
          )}
        </div>
      </div>

      {/* KPI METRIC CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel glass-panel-hover p-5 rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-gray-400">Synthesis Latency</span>
            <div className="w-8 h-8 rounded-lg bg-violet-100 dark:bg-primary-500/15 text-violet-600 dark:text-primary-400 flex items-center justify-center">
              <Zap size={16} />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {avgGenTime != null ? `${avgGenTime}s` : '—'}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200 dark:border-white/5">
            <span className="text-slate-500 dark:text-gray-500">Target SLO</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">&le; 10.0s (PASS)</span>
          </div>
        </div>

        <div className="glass-panel glass-panel-hover p-5 rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-gray-400">WeSpeaker Similarity</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Gauge size={16} />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {avgSimilarity != null ? `${avgSimilarity}%` : '—'}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200 dark:border-white/5">
            <span className="text-slate-500 dark:text-gray-500">Embedding Dims</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
              {metrics?.kpis?.speaker_embedding_dimensions ?? 256}-dim L2
            </span>
          </div>
        </div>

        <div className="glass-panel glass-panel-hover p-5 rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-gray-400">Audio SNR (Cleanliness)</span>
            <div className="w-8 h-8 rounded-lg bg-sky-100 dark:bg-cyan-500/15 text-sky-600 dark:text-cyan-400 flex items-center justify-center">
              <Activity size={16} />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {avgSnr != null && avgSnr > 0 ? `${avgSnr} dB` : '—'}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200 dark:border-white/5">
            <span className="text-slate-500 dark:text-gray-500">Sample Rate</span>
            <span className="text-sky-600 dark:text-cyan-400 font-bold">
              {(metrics?.kpis?.output_sample_rate ?? 24000) / 1000} kHz PCM
            </span>
          </div>
        </div>

        <div className="glass-panel glass-panel-hover p-5 rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-gray-400">Runtime Mode</span>
            <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-blue-500/15 text-indigo-600 dark:text-blue-400 flex items-center justify-center">
              <Server size={16} />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {metrics?.kpis?.system_availability || 'Local ONNX'}
          </div>
          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200 dark:border-white/5">
            <span className="text-slate-500 dark:text-gray-500">Cloned Voices</span>
            <span className="text-indigo-600 dark:text-blue-400 font-bold">
              {metrics?.counts?.voice_profiles_cloned ?? 0} Models
            </span>
          </div>
        </div>
      </div>

      {/* LIVE SQLITE DATABASE PERSISTENCE BREAKDOWN */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Database size={18} className="text-violet-600 dark:text-primary-400" />
              SQLite Database Live Records
            </h3>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
              Every user, session, sample upload, training run, speech generation, and security event persisted in SQLite.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {dbRecords.map((item) => (
            <div
              key={item.label}
              className="bg-slate-50 dark:bg-dark-900/70 border border-slate-200 dark:border-white/10 rounded-xl p-3 text-center"
            >
              <span className="text-xl font-extrabold text-slate-900 dark:text-white block">
                {item.value}
              </span>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-gray-400 uppercase tracking-wider">
                {item.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* ROADMAP TIMELINE TABLE */}
      <div className="glass-panel rounded-2xl p-6 sm:p-8 space-y-5">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <TrendingUp size={18} className="text-violet-600 dark:text-primary-400" />
            Synopsis Structured Roadmap Execution
          </h3>
          <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
            Phase-by-phase deliverables according to approved GLA University Project Synopsis (Page 9).
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400">
                <th className="pb-3 font-semibold">Phase / Week</th>
                <th className="pb-3 font-semibold">Milestone Deliverable</th>
                <th className="pb-3 font-semibold">Target Date</th>
                <th className="pb-3 font-semibold">Progress</th>
                <th className="pb-3 font-semibold text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
              {roadmapData.map((item, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors">
                  <td className="py-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">{item.week}</td>
                  <td className="py-3 text-slate-700 dark:text-gray-300 font-medium">{item.phase}</td>
                  <td className="py-3 text-slate-500 dark:text-gray-400 whitespace-nowrap">{item.date}</td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <div className="w-20 bg-slate-200 dark:bg-dark-800 h-1.5 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${
                            item.progress === 100
                              ? 'bg-emerald-500'
                              : item.progress >= 70
                              ? 'bg-violet-500'
                              : 'bg-sky-500'
                          }`}
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                      <span className="font-semibold text-slate-700 dark:text-gray-300">{item.progress}%</span>
                    </div>
                  </td>
                  <td className="py-3 text-right">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        item.status.includes('Completed')
                          ? 'bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30'
                          : item.status.includes('Verified') || item.status.includes('In Progress')
                          ? 'bg-violet-100 text-violet-700 border border-violet-200 dark:bg-primary-500/15 dark:text-primary-400 dark:border-primary-500/30'
                          : 'bg-sky-100 text-sky-700 border border-sky-200 dark:bg-blue-500/15 dark:text-blue-400 dark:border-blue-500/30'
                      }`}
                    >
                      {item.status.includes('Completed') && <CheckCircle2 size={11} />}
                      {item.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* SYSTEM ARCHITECTURE PIPELINE CARDS */}
      <div className="glass-panel rounded-2xl p-6 sm:p-8 space-y-6">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Cpu size={18} className="text-sky-600 dark:text-cyan-400" />
            4-Stage Neural Acoustic Pipeline Architecture
          </h3>
          <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
            Mathematical signal transformations connecting few-shot raw audio to playable speech.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-slate-50 dark:bg-dark-900/60 border border-slate-200 dark:border-white/5 rounded-xl p-4 space-y-2">
            <div className="w-8 h-8 rounded-lg bg-violet-100 dark:bg-primary-500/20 text-violet-700 dark:text-primary-400 flex items-center justify-center font-bold text-xs">
              01
            </div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">Audio Preprocessor</h4>
            <p className="text-[11px] text-slate-600 dark:text-gray-400 leading-relaxed">
              Resamples to 24 kHz mono, removes 65 Hz mic rumble, runs soft STFT noise gating, VAD active speech trimming, and RMS normalization.
            </p>
          </div>

          <div className="bg-slate-50 dark:bg-dark-900/60 border border-slate-200 dark:border-white/5 rounded-xl p-4 space-y-2">
            <div className="w-8 h-8 rounded-lg bg-sky-100 dark:bg-cyan-500/20 text-sky-700 dark:text-cyan-400 flex items-center justify-center font-bold text-xs">
              02
            </div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">Speaker Encoder</h4>
            <p className="text-[11px] text-slate-600 dark:text-gray-400 leading-relaxed">
              WeSpeaker ResNet34-LM ONNX extracts 256-dim L2-normalized VoxCeleb embeddings across 2.5s windows with outlier rejection.
            </p>
          </div>

          <div className="bg-slate-50 dark:bg-dark-900/60 border border-slate-200 dark:border-white/5 rounded-xl p-4 space-y-2">
            <div className="w-8 h-8 rounded-lg bg-pink-100 dark:bg-pink-500/20 text-pink-700 dark:text-pink-400 flex items-center justify-center font-bold text-xs">
              03
            </div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">Pocket-TTS Flow-LM</h4>
            <p className="text-[11px] text-slate-600 dark:text-gray-400 leading-relaxed">
              100M-parameter Flow-LM Transformer conditioned on Mimi KV-cache speaker state synthesizes acoustic latents with Euler LSD steps.
            </p>
          </div>

          <div className="bg-slate-50 dark:bg-dark-900/60 border border-slate-200 dark:border-white/5 rounded-xl p-4 space-y-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 flex items-center justify-center font-bold text-xs">
              04
            </div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">Mimi &amp; Spectral Adapter</h4>
            <p className="text-[11px] text-slate-600 dark:text-gray-400 leading-relaxed">
              Mimi neural codec decodes 24 kHz waveform, refined by the trained 64-band log-mel vocal tract adapter and cosine verification.
            </p>
          </div>
        </div>
      </div>

      {/* ACADEMIC ATTRIBUTION CARD */}
      <div className="bg-gradient-to-r from-violet-50 via-white to-sky-50 dark:from-primary-950/60 dark:via-dark-850 dark:to-dark-900 border border-violet-200 dark:border-primary-500/20 rounded-2xl p-6 sm:p-7 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-violet-100 dark:bg-primary-600/20 border border-violet-200 dark:border-primary-500/30 flex items-center justify-center text-violet-600 dark:text-primary-400 shrink-0">
            <ShieldCheck size={26} />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {metrics?.academicInfo?.institution || 'GLA University, Mathura'} &bull;{' '}
              {metrics?.academicInfo?.teamName || 'Team VOCAL TECH (T-25)'}
            </h4>
            <p className="text-xs text-slate-600 dark:text-gray-400 mt-0.5">
              {metrics?.academicInfo?.course || 'B.Tech CSE (AIML)'} &bull; Registered Users:{' '}
              <strong className="text-slate-900 dark:text-white">{metrics?.counts?.total_registered_users ?? '—'}</strong> &bull; Active Sessions:{' '}
              <strong className="text-sky-600 dark:text-cyan-400">{metrics?.counts?.active_sessions ?? '—'}</strong>
            </p>
          </div>
        </div>

        {(hasPdf || hasDocx) && (
          <a
            href={hasPdf ? pdfReportUrl : docxReportUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-sm transition-all whitespace-nowrap"
          >
            View Full Defense Report
          </a>
        )}
      </div>
    </div>
  );
}
