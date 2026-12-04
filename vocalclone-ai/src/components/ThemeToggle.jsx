import { Sun, Moon, Monitor } from 'lucide-react';
import { useTheme } from '../context/useTheme';

export default function ThemeToggle({ className = '', compact = false }) {
  const { theme, isDark, setTheme, toggleTheme } = useTheme();

  if (compact) {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all ${
          isDark
            ? 'bg-dark-850 hover:bg-dark-750 border-white/10 text-amber-300'
            : 'bg-white hover:bg-sky-50 border-slate-200 text-slate-700 shadow-sm'
        } ${className}`}
      >
        {isDark ? <Sun size={15} /> : <Moon size={15} className="text-indigo-600" />}
        <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
      </button>
    );
  }

  const options = [
    { id: 'light', label: 'Light', icon: Sun },
    { id: 'dark', label: 'Dark', icon: Moon },
    { id: 'system', label: 'Auto', icon: Monitor },
  ];

  return (
    <div
      role="group"
      aria-label="Theme mode"
      className={`inline-flex items-center p-1 rounded-xl border transition-colors ${
        isDark
          ? 'bg-dark-850 border-white/10'
          : 'bg-slate-100/90 border-slate-200/80 shadow-sm'
      } ${className}`}
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => setTheme(opt.id)}
            title={`Use ${opt.label} theme`}
            aria-pressed={active}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition-all ${
              active
                ? isDark
                  ? 'bg-primary-600 text-white shadow-sm'
                  : 'bg-white text-indigo-700 shadow-sm border border-slate-200/70'
                : isDark
                ? 'text-gray-400 hover:text-gray-200'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Icon
              size={13}
              className={
                active && opt.id === 'light'
                  ? 'text-amber-500'
                  : active && opt.id === 'dark'
                  ? 'text-cyan-300'
                  : ''
              }
            />
            <span className="hidden lg:inline">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
