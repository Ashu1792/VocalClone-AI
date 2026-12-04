import { Check } from 'lucide-react';

const steps = [
  'Upload Voice',
  'Processing',
  'Voice Profile',
  'Enter Text',
  'Generating',
  'Audio Ready',
];

export default function StepIndicator({ currentStep }) {
  return (
    <div className="flex items-center justify-between mb-6 overflow-x-auto pb-2">
      {steps.map((title, index) => {
        const stepNum = index + 1;
        const isCompleted = currentStep > stepNum;
        const isActive = currentStep === stepNum;

        return (
          <div key={index} className="flex items-center">
            <div className="flex flex-col items-center">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                  isCompleted
                    ? 'bg-emerald-500 text-white shadow-sm'
                    : isActive
                    ? 'bg-indigo-600 dark:bg-primary-500 text-white ring-4 ring-indigo-500/20 dark:ring-primary-500/20'
                    : 'bg-slate-200 dark:bg-dark-700 text-slate-500 dark:text-gray-400'
                }`}
              >
                {isCompleted ? <Check size={16} /> : stepNum}
              </div>
              <span
                className={`text-xs mt-1 whitespace-nowrap ${
                  isActive
                    ? 'text-indigo-700 dark:text-white font-semibold'
                    : isCompleted
                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                    : 'text-slate-500 dark:text-gray-400'
                }`}
              >
                {title}
              </span>
            </div>
            {index < steps.length - 1 && (
              <div
                className={`w-8 sm:w-12 h-0.5 mx-1 mt-[-16px] ${
                  isCompleted
                    ? 'bg-emerald-500'
                    : 'bg-slate-200 dark:bg-dark-700'
                }`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
