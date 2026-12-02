import { t } from '../../i18n';

export function Spinner({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const dim = size === 'sm' ? 'h-4 w-4 border-2' : 'h-8 w-8 border-[3px]';
  return (
    <span
      role="status"
      aria-label={t.app.loading}
      className={`inline-block animate-spin rounded-full border-current border-t-transparent ${dim}`}
    />
  );
}

export function FullPageSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center text-indigo-600">
      <Spinner />
    </div>
  );
}
