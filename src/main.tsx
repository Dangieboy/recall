import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { readEnv } from './lib/env';
import { initTheme } from './lib/theme';
import { ConfigErrorPage } from './ConfigErrorPage';
import { FullPageSpinner } from './components/ui/Spinner';

initTheme();

const root = createRoot(document.getElementById('root')!);
const env = readEnv(import.meta.env);

if (!env.ok) {
  root.render(<ConfigErrorPage problems={env.problems} />);
} else {
  // Loaded lazily so the Supabase client is only created with a valid config.
  const App = lazy(() => import('./App'));
  root.render(
    <StrictMode>
      <Suspense fallback={<FullPageSpinner />}>
        <App />
      </Suspense>
    </StrictMode>,
  );
}
