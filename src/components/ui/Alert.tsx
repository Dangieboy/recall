import type { ReactNode } from 'react';
import { t } from '../../i18n';

type Tone = 'error' | 'success' | 'info';

const TONES: Record<Tone, string> = {
  error: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200',
  success:
    'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  info: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200',
};

interface AlertProps {
  tone?: Tone;
  children: ReactNode;
  /** Optional technical detail, hidden behind a disclosure. */
  detail?: string;
}

export function Alert({ tone = 'info', children, detail }: AlertProps) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-4 py-3 text-sm ${TONES[tone]}`}>
      <div>{children}</div>
      {detail && (
        <details className="mt-2 text-xs opacity-80">
          <summary className="cursor-pointer">{t.errors.details}</summary>
          <code className="mt-1 block break-all">{detail}</code>
        </details>
      )}
    </div>
  );
}
