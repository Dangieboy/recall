import { Select } from '../../components/ui/Field';
import type { Deck } from '../../lib/database.types';
import { buildDeckTree, flattenTree } from '../../lib/deckTree';

interface DeckSelectProps {
  label: string;
  decks: Deck[];
  value: string | null;
  onChange: (id: string | null) => void;
  /** If set, offers a "no deck / top level" option with this label. */
  rootLabel?: string;
  /** Deck ids that can't be chosen (e.g. a deck's own subtree when moving it). */
  disabledIds?: string[];
  required?: boolean;
}

/** Deck picker that shows the hierarchy by indentation. */
export function DeckSelect({ label, decks, value, onChange, rootLabel, disabledIds = [], required }: DeckSelectProps) {
  const nodes = flattenTree(buildDeckTree(decks));
  return (
    <Select
      label={label}
      value={value ?? ''}
      required={required}
      onChange={(e) => onChange(e.target.value || null)}
    >
      {rootLabel !== undefined ? <option value="">{rootLabel}</option> : value === null && <option value="" disabled />}
      {nodes.map((n) => (
        <option key={n.deck.id} value={n.deck.id} disabled={disabledIds.includes(n.deck.id)}>
          {'   '.repeat(n.depth)}
          {n.deck.name}
        </option>
      ))}
    </Select>
  );
}
