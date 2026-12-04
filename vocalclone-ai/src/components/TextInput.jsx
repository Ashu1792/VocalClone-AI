import { Sparkles, Loader2, Terminal, Eraser } from 'lucide-react';

const SAMPLE_PROMPTS = [
  {
    label: 'GLA Presentation',
    text: 'Good afternoon respected mentor Sir Mohmmad Jari and evaluation panel. This is VocalClone AI presenting our few-shot neural speech engine.',
  },
  {
    label: 'AI Cloned Voice',
    text: 'Few-shot voice cloning enables realistic, personalized speech synthesis from only five to ten seconds of reference audio.',
  },
  {
    label: 'J.A.R.V.I.S. Briefing',
    text: 'All diagnostic subroutines complete, sir. Neural acoustic vocoder conditioned and standing by for your instructions.',
  },
  {
    label: 'Conversational',
    text: 'Namaste! It is exciting to see neural speech synthesis capturing unique speaker pitch, cadence, and vocal tract formants with high fidelity.',
  },
];

export default function TextInput({
  value,
  onChange,
  onGenerate,
  isProcessing,
  disabled = false,
  disabledReason = '',
}) {
  const maxLength = 1500;
  const text = value ?? '';
  const trimmed = text.trim();
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
  const estSeconds = wordCount > 0 ? Math.max(1, Math.round(wordCount / 2.4)) : 0;

  return (
    <div className="space-y-3.5">
      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-gray-400 font-medium">
            <Terminal size={14} className="text-violet-600 dark:text-primary-400" />
            <span>Quick Test Scripts:</span>
          </div>
          {text && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="text-[11px] text-slate-500 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white flex items-center gap-1 transition-colors"
            >
              <Eraser size={12} /> Clear
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SAMPLE_PROMPTS.map((p, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onChange(p.text)}
              className="text-[11px] bg-slate-100 hover:bg-violet-50 dark:bg-dark-900/80 dark:hover:bg-dark-750 text-slate-700 hover:text-violet-700 dark:text-gray-300 dark:hover:text-white px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 hover:border-violet-300 dark:hover:border-primary-500/40 transition-all font-medium"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative">
        <textarea
          value={text}
          onChange={(e) => onChange(e.target.value.slice(0, maxLength))}
          placeholder={
            disabled
              ? disabledReason || 'Select or clone a voice on the left to enable speech synthesis...'
              : 'Type or paste the text you want your cloned voice to speak...'
          }
          rows={4}
          className="w-full bg-white dark:bg-dark-900/90 border border-slate-300 dark:border-white/10 rounded-2xl p-4 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500/40 resize-y min-h-[112px] transition-all leading-relaxed shadow-sm"
        />
      </div>

      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-0.5">
        <span className="text-xs text-slate-500 dark:text-gray-500">
          <strong className="text-slate-700 dark:text-gray-300">{text.length}</strong> / {maxLength} chars &bull;{' '}
          <strong className="text-slate-700 dark:text-gray-300">{wordCount}</strong> words
          {estSeconds > 0 ? ` (~${estSeconds}s audio)` : ''}
        </span>

        <button
          type="button"
          onClick={() => onGenerate(text)}
          disabled={!trimmed || isProcessing || disabled}
          title={disabled ? disabledReason : 'Generate speech with selected voice'}
          className="w-full sm:w-auto flex items-center justify-center gap-2 bg-gradient-to-r from-violet-600 via-indigo-600 to-sky-600 hover:from-violet-500 hover:to-sky-500 text-white px-6 py-3 rounded-xl font-bold text-xs shadow-lg shadow-violet-500/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isProcessing ? (
            <>
              <Loader2 className="animate-spin" size={16} /> Synthesizing Waveform...
            </>
          ) : (
            <>
              <Sparkles size={16} /> Synthesize Cloned Speech
            </>
          )}
        </button>
      </div>
    </div>
  );
}
