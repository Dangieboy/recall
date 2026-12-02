import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { UpdateBanner } from './components/UpdateBanner';
import { AuthProvider } from './features/auth/AuthProvider';
import { LoginPage } from './features/auth/LoginPage';
import { RequireAuth } from './features/auth/RequireAuth';
import { CardEditorPage } from './features/decks/CardEditorPage';
import { CardsPage } from './features/decks/CardsPage';
import { DeckPage } from './features/decks/DeckPage';
import { DecksPage } from './features/decks/DecksPage';
import { ImportPage } from './features/import/ImportPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { SettingsProvider } from './features/settings/SettingsProvider';
import { StatsPage } from './features/stats/StatsPage';
import { SessionSummaryPage } from './features/study/SessionSummaryPage';
import { StudySessionPage } from './features/study/StudySessionPage';
import { StudySetupPage } from './features/study/StudySetupPage';

export default function App() {
  return (
    <AuthProvider>
      <UpdateBanner />
      <HashRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <RequireAuth>
                <SettingsProvider>
                  <AppLayout />
                </SettingsProvider>
              </RequireAuth>
            }
          >
            <Route index element={<Navigate to="/decks" replace />} />
            <Route path="decks" element={<DecksPage />} />
            <Route path="decks/:deckId" element={<DeckPage />} />
            <Route path="cards" element={<CardsPage />} />
            <Route path="cards/new" element={<CardEditorPage key="new" />} />
            <Route path="cards/:cardId" element={<CardEditorPage />} />
            <Route path="study" element={<StudySetupPage />} />
            <Route path="study/session" element={<StudySessionPage />} />
            <Route path="study/sessions/:sessionId" element={<SessionSummaryPage />} />
            <Route path="stats" element={<StatsPage />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  );
}
