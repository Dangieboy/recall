import { useId, type InputHTMLAttributes } from 'react';
import { fieldClass } from './Field';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** Keep the label for screen readers only (e.g. search fields with a placeholder). */
  hideLabel?: boolean;
}

export function Input({ label, hideLabel = false, id, className = '', ...rest }: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor={inputId}
        className={hideLabel ? 'sr-only' : 'text-sm font-medium text-slate-700 dark:text-slate-300'}
      >
        {label}
      </label>
      {/* text-base (inside fieldClass) avoids iOS zooming into the field on focus. */}
      <input id={inputId} className={`${fieldClass} ${className}`} {...rest} />
    </div>
  );
}
