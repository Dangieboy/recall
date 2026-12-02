import type { EnvProblem } from './lib/env';
import { t } from './i18n';

function describe(problem: EnvProblem): string {
  switch (problem.kind) {
    case 'missing':
      return t.config.missing(problem.name);
    case 'invalidUrl':
      return t.config.invalidUrl(problem.name);
    case 'secretKey':
      return t.config.secretKey(problem.name);
  }
}

export function ConfigErrorPage({ problems }: { problems: EnvProblem[] }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div role="alert" className="w-full max-w-lg rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100">
        <h1 className="mb-2 text-lg font-bold">{t.config.title}</h1>
        <p className="mb-3 text-sm">{t.config.intro}</p>
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm">
          {problems.map((p) => (
            <li key={`${p.kind}-${p.name}`}>{describe(p)}</li>
          ))}
        </ul>
        <p className="text-sm">{t.config.howToFix}</p>
      </div>
    </main>
  );
}
