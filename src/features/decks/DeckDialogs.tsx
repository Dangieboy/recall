import { useEffect, useState, type FormEvent } from 'react';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import type { Deck } from '../../lib/database.types';
import { descendantIds, wouldCreateCycle } from '../../lib/deckTree';
import { errorDetail, toUserMessage } from '../../lib/errors';
import { t } from '../../i18n';
import { createDeck, deleteDeck, updateDeck } from './decksApi';
import type { DeckCounts } from './deckStats';
import { DeckSelect } from './DeckSelect';

export type DeckDialogState =
  | { kind: 'create'; parentId: string | null }
  | { kind: 'rename'; deck: Deck }
  | { kind: 'move'; deck: Deck }
  | { kind: 'delete'; deck: Deck }
  | null;

interface DeckDialogsProps {
  state: DeckDialogState;
  decks: Deck[];
  counts: Map<string, DeckCounts>;
  onClose: () => void;
  /** Called after a successful change; `created` is set for new decks. */
  onDone: (created?: Deck) => void;
}

export function DeckDialogs({ state, decks, counts, onClose, onDone }: DeckDialogsProps) {
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setError(null);
    if (!state) return;
    if (state.kind === 'create') {
      setName('');
      setParentId(state.parentId);
    } else if (state.kind !== 'delete') {
      setName(state.deck.name);
      setParentId(state.deck.parent_id);
    }
  }, [state]);

  if (state?.kind === 'delete') {
    const c = counts.get(state.deck.id);
    const subdecks = descendantIds(decks, state.deck.id).length - 1;
    return (
      <ConfirmDialog
        open
        title={t.decks.deleteTitle}
        message={t.decks.deleteText(state.deck.name, c?.total ?? 0, subdecks)}
        confirmLabel={t.common.delete}
        danger
        onClose={onClose}
        onConfirm={async () => {
          await deleteDeck(state.deck.id);
          onDone();
        }}
      />
    );
  }

  const open = state !== null;
  const title =
    state?.kind === 'create' ? t.decks.createTitle : state?.kind === 'rename' ? t.decks.renameTitle : t.decks.moveTitle;
  const showName = state?.kind === 'create' || state?.kind === 'rename';
  const showParent = state?.kind === 'create' || state?.kind === 'move';
  const cycle = state?.kind === 'move' && wouldCreateCycle(decks, state.deck.id, parentId);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!state || cycle) return;
    setBusy(true);
    setError(null);
    try {
      if (state.kind === 'create') {
        onDone(await createDeck(name, parentId));
      } else if (state.kind === 'rename') {
        await updateDeck(state.deck.id, { name });
        onDone();
      } else if (state.kind === 'move') {
        await updateDeck(state.deck.id, { parent_id: parentId });
        onDone();
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const formId = 'deck-dialog-form';
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form={formId} loading={busy} disabled={cycle || (showName && !name.trim())}>
            {state?.kind === 'create' ? t.common.create : state?.kind === 'move' ? t.common.move : t.common.save}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-4">
        {showName && (
          <Input label={t.decks.name} value={name} onChange={(e) => setName(e.target.value)} required autoFocus maxLength={200} />
        )}
        {showParent && (
          <DeckSelect
            label={t.decks.parent}
            decks={decks}
            value={parentId}
            onChange={setParentId}
            rootLabel={t.decks.noParent}
            disabledIds={state?.kind === 'move' ? descendantIds(decks, state.deck.id) : []}
          />
        )}
        {cycle && <Alert tone="error">{t.decks.cycleError}</Alert>}
        {error !== null && (
          <Alert tone="error" detail={errorDetail(error)}>
            {toUserMessage(error)}
          </Alert>
        )}
      </form>
    </Dialog>
  );
}
