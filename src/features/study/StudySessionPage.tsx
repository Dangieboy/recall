import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { CardContent } from '../../components/CardContent';
import { LevelBadge } from '../../components/StatusBar';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Textarea } from '../../components/ui/Field';
import { FullPageSpinner } from '../../components/ui/Spinner';
import { inkOn, LEVEL_COLOR_HEX } from '../../components/ui/levelColors';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { resolveLevel, topLevel, type RatingLevel } from '../../lib/settings';
import { t } from '../../i18n';
import { useAuth } from '../auth/AuthContext';
import { updateCard } from '../decks/cardsApi';
import { useSettings } from '../settings/SettingsContext';
import {
  applyRating,
  cappedDuration,
  currentCard,
  formatClock,
  isFinished,
  pruneMissingCards,
  remainingMs,
  undoLast,
  type ActiveSession,
} from './session';
import { finishActiveSession, hydrateSessionCards, loadActiveSession, saveActiveSession } from './studyApi';
import { getSyncQueue } from './sync';

export interface SummaryLocationState {
  entries: ActiveSession['entries'];
}

export function StudySessionPage() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const [session, setSession] = useState<ActiveSession | null>(() => (user ? loadActiveSession(user.id) : null));
  const [hydrated, setHydrated] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  // The answer is visible for the card at this queue position.
  const [revealedAt, setRevealedAt] = useState<number | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [noteFor, setNoteFor] = useState<string | null>(null); // card id of the last weak rating
  const [noteOpen, setNoteOpen] = useState(false);
  const shownAt = useRef(performance.now());
  const levels = settings.levels;
  const top = topLevel(levels);

  // Session timer: time with the page open and visible, saved with the session.
  const [elapsed, setElapsed] = useState(() => session?.elapsedMs ?? 0);
  const elapsedRef = useRef(elapsed);
  const sessionRef = useRef(session);
  const finishedRef = useRef(false);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  const save = useCallback((s: ActiveSession) => {
    if (!finishedRef.current) saveActiveSession({ ...s, elapsedMs: Math.round(elapsedRef.current) });
  }, []);

  // Restore card contents (e.g. after a reload) and drop deleted cards.
  const hydrate = useCallback(async () => {
    if (!session) return;
    setLoadError(null);
    try {
      const full = pruneMissingCards(await hydrateSessionCards(session));
      setSession(full);
      save(full);
      setHydrated(true);
    } catch (err) {
      setLoadError(err);
    }
    // Only on mount / retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const card = session ? currentCard(session) : null;
  const position = session?.position ?? 0;
  const revealed = revealedAt === position;
  const reveal = useCallback(() => setRevealedAt(position), [position]);

  // Start timing whenever a new card is shown.
  useEffect(() => {
    shownAt.current = performance.now();
  }, [position]);

  const remaining = session ? remainingMs(session, elapsed) : null;
  const timeUp = remaining === 0;
  const hasLimit = !!session?.filter.timeLimitMin;

  useEffect(() => {
    if (!hasLimit || !hydrated) return;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      // Count only visible time; cap a single step so a frozen tab does not jump ahead.
      if (document.visibilityState === 'visible') {
        elapsedRef.current += Math.min(now - last, 5000);
        setElapsed(elapsedRef.current);
      }
      last = now;
    };
    const persist = () => {
      if (sessionRef.current) save(sessionRef.current);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        tick();
        persist();
      } else {
        last = performance.now(); // the hidden time does not count
      }
    };
    const id = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', persist);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, [hasLimit, hydrated, save]);

  const finish = useCallback(
    (s: ActiveSession) => {
      finishedRef.current = true;
      finishActiveSession(s);
      if (s.entries.length === 0) {
        navigate('/study', { replace: true });
        return;
      }
      const state: SummaryLocationState = { entries: s.entries };
      navigate(`/study/sessions/${s.id}`, { replace: true, state });
    },
    [navigate],
  );

  const rate = useCallback(
    (level: RatingLevel) => {
      if (!session || !card || !revealed) return;
      const isTop = level.id === top.id;
      const { session: next, entry } = applyRating(session, {
        clientId: crypto.randomUUID(),
        level,
        isTop,
        durationMs: cappedDuration(performance.now() - shownAt.current),
        reviewedAt: new Date().toISOString(),
      });
      getSyncQueue(session.userId).enqueue({
        kind: 'rate',
        client_id: entry.clientId,
        card_id: entry.cardId,
        level_id: entry.levelId,
        score: entry.score,
        is_top: isTop,
        duration_ms: entry.durationMs,
        session_id: session.id,
        reviewed_at: entry.reviewedAt,
      });
      setNoteFor(!isTop && settings.study.notePrompt ? entry.cardId : null);
      // Time is up: the card that was open when it ran out is the last one.
      if (isFinished(next) || timeUp) {
        finish(next);
      } else {
        setSession(next);
        save(next);
      }
    },
    [session, card, revealed, top.id, settings.study.notePrompt, finish, timeUp, save],
  );

  const undo = useCallback(() => {
    if (!session) return;
    const result = undoLast(session);
    if (!result) return;
    const queue = getSyncQueue(session.userId);
    if (!queue.cancelRate(result.entry.clientId)) queue.enqueue({ kind: 'undo', client_id: result.entry.clientId });
    setSession(result.session);
    save(result.session);
    setNoteFor(null);
    // Show the answer again so the card can be re-rated right away.
    setRevealedAt(result.session.position);
  }, [session, save]);

  // Keyboard: Space/Enter reveal, 1..n rate, Z/Backspace undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirmEnd || noteOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if ((e.key === ' ' || e.key === 'Enter') && !revealed) {
        e.preventDefault();
        reveal();
      } else if (revealed && /^[1-9]$/.test(e.key)) {
        const level = levels[Number(e.key) - 1];
        if (level) {
          e.preventDefault();
          rate(level);
        }
      } else if (e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [revealed, reveal, levels, rate, undo, confirmEnd, noteOpen]);

  // All remaining cards were deleted meanwhile: end the session.
  useEffect(() => {
    if (hydrated && session && !currentCard(session)) finish(session);
  }, [hydrated, session, finish]);

  if (!user) return null;
  if (!session) return <Navigate to="/study" replace />;
  if (loadError !== null) {
    return (
      <div className="flex flex-col gap-3">
        <Alert tone="error" detail={errorDetail(loadError)}>
          {t.study.loadFailed} {toUserMessage(loadError)}
        </Alert>
        <div className="flex gap-2">
          <Button onClick={() => void hydrate()}>{t.common.retry}</Button>
          <Button variant="secondary" onClick={() => finish(session)}>
            {t.study.end}
          </Button>
        </div>
      </div>
    );
  }
  if (!hydrated) return <FullPageSpinner />;
  if (!card) return null;

  const total = session.queue.length;
  const isRepeat = session.queue.indexOf(card.id) < session.position;
  const status = resolveLevel(levels, card.status_level, card.status_score);

  return (
    // On phones the column fills the screen so the buttons sit at the bottom, in thumb reach.
    <div className="mx-auto flex min-h-[calc(100dvh-7rem-env(safe-area-inset-bottom))] max-w-2xl flex-col gap-4 md:min-h-0">
      {/* Progress + controls */}
      <div className="flex items-center gap-3">
        <Button variant="ghost" onClick={() => setConfirmEnd(true)} aria-label={t.study.end} className="px-2">
          <span aria-hidden="true" className="text-lg">✕</span>
        </Button>
        <div
          className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={session.position}
        >
          <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${(session.position / total) * 100}%` }} />
        </div>
        <span className="text-sm text-slate-500 tabular-nums dark:text-slate-400">{t.study.progress(session.position + 1, total)}</span>
        {remaining !== null && (
          <span
            role="timer"
            aria-label={t.study.timeLeft}
            className={`text-sm font-medium tabular-nums ${
              remaining < 60_000 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            ⏱ {formatClock(remaining)}
          </span>
        )}
        <Button variant="ghost" onClick={undo} disabled={session.entries.length === 0} className="px-2">
          ↶ <span className="hidden sm:inline">{t.study.undo}</span>
        </Button>
      </div>

      {timeUp && (
        <div role="status" className="rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-900 ring-1 ring-indigo-200 dark:bg-indigo-950 dark:text-indigo-100 dark:ring-indigo-900">
          {t.study.timeUp}
        </div>
      )}

      {noteFor && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950 dark:text-amber-100 dark:ring-amber-900">
          <span>{t.study.notePrompt}</span>
          <Button variant="secondary" className="min-h-9 py-1" onClick={() => setNoteOpen(true)}>
            {t.study.noteAdd}
          </Button>
        </div>
      )}

      {/* Card */}
      <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8 dark:bg-slate-900 dark:ring-slate-800">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <LevelBadge level={status} />
          {isRepeat && (
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
              {t.study.repeatBadge}
            </span>
          )}
          {card.tags.slice(0, 3).map((tg) => (
            <span key={tg} className="text-xs text-slate-500 dark:text-slate-400">
              #{tg}
            </span>
          ))}
        </div>
        <CardContent content={card.front} format={card.content_format} className="text-lg" />
        {revealed && (
          <>
            <hr className="my-6 border-slate-200 dark:border-slate-700" />
            <CardContent content={card.back} format={card.content_format} className="text-lg" />
            {card.note && (
              <div className="mt-6 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                <span className="font-semibold">{t.editor.note}: </span>
                <span className="whitespace-pre-wrap">{card.note}</span>
              </div>
            )}
          </>
        )}
      </article>

      {/* Actions */}
      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 mt-auto md:bottom-4 md:mt-0">
        {!revealed ? (
          <Button fullWidth className="min-h-14 text-base shadow-lg" onClick={reveal}>
            {t.study.showAnswer}
          </Button>
        ) : (
          <div className="rounded-2xl bg-white/95 p-2 shadow-lg ring-1 ring-slate-200 backdrop-blur dark:bg-slate-900/95 dark:ring-slate-800">
            <p className="sr-only">{t.study.rateQuestion}</p>
            <div
              className="grid gap-2"
              style={{ gridTemplateColumns: `repeat(${levels.length <= 4 ? levels.length : Math.ceil(levels.length / 2)}, minmax(0, 1fr))` }}
            >
              {levels.map((l, i) => {
                const bg = LEVEL_COLOR_HEX[l.color];
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => rate(l)}
                    className="flex min-h-14 flex-col items-center justify-center rounded-xl px-2 py-2 text-sm font-semibold transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 active:opacity-80"
                    style={{ backgroundColor: bg, color: inkOn(bg) }}
                  >
                    <span>{l.label}</span>
                    <span className="hidden text-xs font-normal opacity-80 md:inline">{i + 1}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
      <p className="hidden text-center text-xs text-slate-500 md:block dark:text-slate-400">{t.study.keyboardHint(levels.length)}</p>

      <ConfirmDialog
        open={confirmEnd}
        title={t.study.endTitle}
        message={t.study.endText(session.entries.length)}
        confirmLabel={t.study.end}
        onClose={() => setConfirmEnd(false)}
        onConfirm={() => finish(session)}
      />
      {noteFor && (
        <NoteDialog
          open={noteOpen}
          cardId={noteFor}
          initial={session.cards[noteFor]?.note ?? ''}
          onClose={() => setNoteOpen(false)}
          onSaved={(note) => {
            setNoteOpen(false);
            setNoteFor(null);
            const c = session.cards[noteFor];
            if (c) {
              const next = { ...session, cards: { ...session.cards, [noteFor]: { ...c, note } } };
              setSession(next);
              save(next);
            }
          }}
        />
      )}
    </div>
  );
}

function NoteDialog({
  open,
  cardId,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  cardId: string;
  initial: string;
  onClose: () => void;
  onSaved: (note: string | null) => void;
}) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setText(initial);
      setError(null);
    }
  }, [open, initial]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const note = text.trim() || null;
      await updateCard(cardId, { note });
      onSaved(note);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t.study.noteTitle}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t.common.cancel}
          </Button>
          <Button onClick={save} loading={busy}>
            {t.common.save}
          </Button>
        </>
      }
    >
      <Textarea
        label={t.study.noteLabel}
        placeholder={t.study.notePlaceholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        className="font-sans"
        autoFocus
      />
      {error !== null && (
        <div className="mt-3">
          <Alert tone="error" detail={errorDetail(error)}>
            {toUserMessage(error)}
          </Alert>
        </div>
      )}
    </Dialog>
  );
}
