import { useEffect, useState } from 'react';
import { PageHeader } from '../../components/layout/PageHeader';
import { LogoutIcon } from '../../components/layout/icons';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Checkbox, Panel, Select } from '../../components/ui/Field';
import { Input } from '../../components/ui/Input';
import { inkOn, LEVEL_COLOR_HEX } from '../../components/ui/levelColors';
import { errorDetail, toUserMessage } from '../../lib/errors';
import {
  DEFAULT_SETTINGS,
  LEVEL_COLORS,
  MAX_LABEL_LENGTH,
  MAX_LEVELS,
  newLevelId,
  sortLevels,
  STUDY_ORDERS,
  validateLevels,
  type LevelColor,
  type RatingLevel,
  type Settings,
  type StudyOrder,
} from '../../lib/settings';
import { getThemePref, setThemePref, type ThemePref } from '../../lib/theme';
import { t } from '../../i18n';
import { useAuth } from '../auth/AuthContext';
import { signOut } from '../auth/authApi';
import { useSyncStatus, getSyncQueue } from '../study/sync';
import { exportAllData } from './exportData';
import { useSettings } from './SettingsContext';

function sameSettings(a: Settings, b: Settings): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function LevelEditor({ levels, onChange }: { levels: RatingLevel[]; onChange: (levels: RatingLevel[]) => void }) {
  const update = (id: string, patch: Partial<RatingLevel>) => onChange(levels.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const topScore = Math.max(...levels.map((l) => l.score));
  return (
    <div className="flex flex-col gap-3">
      {levels.map((l) => (
        <div key={l.id} className="grid grid-cols-[1fr_5rem] items-end gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[1fr_5rem_9rem_12rem] dark:bg-slate-800/50">
          <Input
            label={t.settings.levelLabel}
            value={l.label}
            maxLength={MAX_LABEL_LENGTH}
            onChange={(e) => update(l.id, { label: e.target.value })}
          />
          <Input
            label={t.settings.levelScore}
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={Number.isNaN(l.score) ? '' : l.score}
            onChange={(e) => update(l.id, { score: e.target.value === '' ? NaN : Number(e.target.value) })}
          />
          <Select label={t.settings.levelColor} value={l.color} onChange={(e) => update(l.id, { color: e.target.value as LevelColor })}>
            {LEVEL_COLORS.map((c) => (
              <option key={c} value={c}>
                {t.settings.colors[c]}
              </option>
            ))}
          </Select>
          <div className="col-span-2 flex items-center justify-between gap-2 sm:col-span-1">
            <span
              className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-center truncate rounded-lg px-3 text-sm font-semibold"
              style={{ backgroundColor: LEVEL_COLOR_HEX[l.color], color: inkOn(LEVEL_COLOR_HEX[l.color]) }}
            >
              {l.label || '…'}
            </span>
            {l.score === topScore && <span className="text-xs text-slate-500 sm:hidden">{t.settings.topLevel}</span>}
            <Button
              variant="ghost"
              aria-label={t.settings.removeLevel(l.label)}
              title={t.settings.removeLevel(l.label)}
              onClick={() => onChange(levels.filter((x) => x.id !== l.id))}
              disabled={levels.length <= 2}
              className="px-3"
            >
              ✕
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  const { settings, loadError, save } = useSettings();
  const sync = useSyncStatus();
  const [draft, setDraft] = useState<Settings>(settings);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [theme, setTheme] = useState<ThemePref>(getThemePref);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<unknown>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<unknown>(null);

  useEffect(() => setDraft(settings), [settings]);

  const dirty = !sameSettings(draft, settings);
  const problems = validateLevels(draft.levels);
  const removed = settings.levels.filter((l) => !draft.levels.some((d) => d.id === l.id));
  const setStudy = (patch: Partial<Settings['study']>) => setDraft((d) => ({ ...d, study: { ...d.study, ...patch } }));

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      await save({ ...draft, levels: sortLevels(draft.levels.map((l) => ({ ...l, label: l.label.trim() }))) });
      setSaved(true);
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  async function handleExport() {
    setExporting(true);
    setExportError(null);
    try {
      await exportAllData(settings);
    } catch (err) {
      setExportError(err);
    } finally {
      setExporting(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
    } catch (err) {
      setSignOutError(err);
      setSigningOut(false);
    }
  }

  return (
    <>
      <PageHeader title={t.settings.title} />
      <div className="flex flex-col gap-5 pb-20">
        {loadError !== null && <Alert tone="info">{t.settings.loadError}</Alert>}

        <Panel>
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 className="font-semibold">{t.settings.scale}</h2>
            <Button variant="ghost" onClick={() => setDraft((d) => ({ ...d, levels: DEFAULT_SETTINGS.levels }))}>
              {t.settings.restoreDefaults}
            </Button>
          </div>
          <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">{t.settings.scaleIntro}</p>
          <LevelEditor levels={draft.levels} onChange={(levels) => setDraft((d) => ({ ...d, levels }))} />
          <div className="mt-3">
            <Button
              variant="secondary"
              disabled={draft.levels.length >= MAX_LEVELS}
              onClick={() =>
                setDraft((d) => {
                  const used = new Set(d.levels.map((l) => l.score));
                  const score = [50, 60, 25, 85, 10, 90, 35, 65].find((s) => !used.has(s)) ?? 55;
                  const color = LEVEL_COLORS.find((c) => !d.levels.some((l) => l.color === c)) ?? 'slate';
                  return { ...d, levels: [...d.levels, { id: newLevelId(d.levels), label: t.settings.newLevel, score, color }] };
                })
              }
            >
              + {t.settings.addLevel}
            </Button>
          </div>
          {problems.length > 0 && (
            <div className="mt-3">
              <Alert tone="error">
                {problems.map((p) => (
                  <p key={p}>{t.settings.levelProblems[p]}</p>
                ))}
              </Alert>
            </div>
          )}
          {removed.length > 0 && problems.length === 0 && (
            <div className="mt-3">
              <Alert tone="info">{t.settings.removedLevels(removed.map((l) => `„${l.label}“`).join(', '))}</Alert>
            </div>
          )}
        </Panel>

        <Panel>
          <h2 className="mb-3 font-semibold">{t.settings.mastered}</h2>
          <div className="max-w-xs">
            <Input
              label={t.settings.masteredLabel}
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              value={draft.masteredStreak}
              onChange={(e) => setDraft((d) => ({ ...d, masteredStreak: Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1))) }))}
            />
          </div>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{t.settings.masteredHint}</p>
        </Panel>

        <Panel className="flex flex-col gap-4">
          <h2 className="font-semibold">{t.settings.study}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label={t.study.order} value={draft.study.order} onChange={(e) => setStudy({ order: e.target.value as StudyOrder })}>
              {STUDY_ORDERS.map((o) => (
                <option key={o} value={o}>
                  {t.study.orders[o]}
                </option>
              ))}
            </Select>
            <Select
              label={t.study.limit}
              value={draft.study.limit ?? 'all'}
              onChange={(e) => setStudy({ limit: e.target.value === 'all' ? null : Number(e.target.value) })}
            >
              {[10, 20, 30, 50, 100, 200].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
              <option value="all">{t.study.limitAll}</option>
            </Select>
          </div>
          <Checkbox
            label={t.study.repeatFailed}
            description={t.study.repeatFailedHint}
            checked={draft.study.repeatFailed}
            onChange={(e) => setStudy({ repeatFailed: e.target.checked })}
          />
          <Checkbox
            label={t.settings.notePrompt}
            description={t.settings.notePromptHint}
            checked={draft.study.notePrompt}
            onChange={(e) => setStudy({ notePrompt: e.target.checked })}
          />
        </Panel>

        <Panel>
          <h2 className="mb-3 font-semibold">{t.settings.appearance}</h2>
          <div className="max-w-xs">
            <Select
              label={t.settings.theme}
              value={theme}
              onChange={(e) => {
                const pref = e.target.value as ThemePref;
                setTheme(pref);
                setThemePref(pref);
              }}
            >
              {(['system', 'light', 'dark'] as const).map((p) => (
                <option key={p} value={p}>
                  {t.settings.themes[p]}
                </option>
              ))}
            </Select>
          </div>
        </Panel>

        <Panel>
          <h2 className="mb-2 font-semibold">{t.settings.sync}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {sync.pending > 0 ? t.sync.pending(sync.pending) : t.settings.syncIdle}
          </p>
          {sync.failed > 0 && (
            <div className="mt-2">
              <Alert tone="error" detail={sync.lastError ?? undefined}>
                {t.sync.failed(sync.failed)}
              </Alert>
            </div>
          )}
          {(sync.pending > 0 || sync.failed > 0) && (
            <div className="mt-3 flex gap-2">
              {sync.pending > 0 && (
                <Button variant="secondary" loading={sync.syncing} onClick={() => user && void getSyncQueue(user.id).flush()}>
                  {t.sync.syncNow}
                </Button>
              )}
              {sync.failed > 0 && (
                <Button variant="ghost" onClick={() => user && getSyncQueue(user.id).clearFailed()}>
                  {t.sync.dismiss}
                </Button>
              )}
            </div>
          )}
        </Panel>

        <Panel>
          <h2 className="mb-2 font-semibold">{t.settings.data}</h2>
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">{t.settings.exportText}</p>
          {exportError !== null && (
            <div className="mb-3">
              <Alert tone="error" detail={errorDetail(exportError)}>
                {toUserMessage(exportError)}
              </Alert>
            </div>
          )}
          <Button variant="secondary" onClick={handleExport} loading={exporting}>
            {exporting ? t.settings.exporting : t.settings.export}
          </Button>
        </Panel>

        <Panel>
          <h2 className="mb-2 font-semibold">{t.settings.account}</h2>
          {user?.email && <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">{t.auth.signedInAs(user.email)}</p>}
          {signOutError !== null && (
            <div className="mb-4">
              <Alert tone="error" detail={errorDetail(signOutError)}>
                {toUserMessage(signOutError)}
              </Alert>
            </div>
          )}
          <Button variant="secondary" onClick={handleSignOut} loading={signingOut}>
            {!signingOut && <LogoutIcon className="h-5 w-5" />}
            {t.auth.signOut}
          </Button>
        </Panel>
      </div>

      {(dirty || saved || saveError !== null) && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 px-4 md:bottom-4 md:left-60">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/95 p-3 shadow-lg ring-1 ring-slate-200 backdrop-blur dark:bg-slate-900/95 dark:ring-slate-800">
            <span className="px-1 text-sm" role="status">
              {saveError !== null ? (
                <span className="text-red-700 dark:text-red-400">{toUserMessage(saveError)}</span>
              ) : dirty ? (
                t.settings.unsaved
              ) : (
                t.common.saved
              )}
            </span>
            {dirty && (
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setDraft(settings)} disabled={saving}>
                  {t.settings.discard}
                </Button>
                <Button onClick={handleSave} loading={saving} disabled={problems.length > 0}>
                  {t.common.save}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
