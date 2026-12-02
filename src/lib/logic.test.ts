import { describe, expect, it } from 'vitest';
import { detectDelimiter, parseDelimited, rowsToCards } from '../features/import/textImport';
import { renderContent, stripHtml, toPlainText } from './content';
import type { Deck } from './database.types';
import { buildDeckTree, deckPath, descendantIds, expandDeckSelection, flattenTree, wouldCreateCycle } from './deckTree';
import { storageKeyFor } from './mediaKeys';
import { escapeLike, inList, searchFilter } from './postgrest';
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  remapRemovedLevels,
  resolveLevel,
  topLevel,
  validateLevels,
  type RatingLevel,
} from './settings';
import { parseTags } from './tags';

describe('settings', () => {
  it('falls back to defaults for garbage', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ levels: [{ id: 'x' }], masteredStreak: 'a' })).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid custom scales sorted and clamps numbers', () => {
    const s = normalizeSettings({
      levels: [
        { id: 'b', label: 'Ja', score: 100, color: 'emerald' },
        { id: 'a', label: 'Nein', score: 0, color: 'nope' },
      ],
      masteredStreak: 500,
      study: { order: 'weakest', limit: null, repeatFailed: false },
    });
    expect(s.levels.map((l) => l.id)).toEqual(['a', 'b']);
    expect(s.levels[0]!.color).toBe('slate');
    expect(s.masteredStreak).toBe(50);
    expect(s.study).toEqual({ order: 'weakest', limit: null, repeatFailed: false, notePrompt: true });
  });

  it('validates scales', () => {
    const l = (id: string, score: number, label = 'x'): RatingLevel => ({ id, label, score, color: 'red' });
    expect(validateLevels([l('a', 0)])).toEqual(['tooFew']);
    expect(validateLevels([l('a', 0), l('b', 0, ' ')]).sort()).toEqual(['duplicateScore', 'emptyLabel']);
    expect(validateLevels([l('a', 0), l('b', 101)])).toEqual(['scoreRange']);
  });

  it('resolves levels, also for deleted ones', () => {
    const levels = DEFAULT_SETTINGS.levels;
    expect(resolveLevel(levels, null, null)).toBeNull();
    expect(resolveLevel(levels, 'good', 75)?.id).toBe('good');
    expect(resolveLevel(levels, 'gone', 90)?.id).toBe('easy');
    expect(topLevel(levels).id).toBe('easy');
  });

  it('maps removed levels to the nearest remaining one', () => {
    const next = DEFAULT_SETTINGS.levels.filter((l) => l.id !== 'hard');
    expect(remapRemovedLevels(DEFAULT_SETTINGS.levels, next)).toEqual(new Map([['hard', 'good']]));
  });
});

describe('deck tree', () => {
  const d = (id: string, name: string, parent: string | null = null): Deck => ({
    id,
    name,
    parent_id: parent,
    user_id: 'u',
    created_at: '',
  });
  const decks = [d('1', 'Sprachen'), d('2', 'Spanisch', '1'), d('3', 'Englisch', '1'), d('4', 'Verben', '2'), d('5', 'Andere')];

  it('builds a sorted tree', () => {
    expect(flattenTree(buildDeckTree(decks)).map((n) => `${n.depth}${n.deck.name}`)).toEqual([
      '0Andere',
      '0Sprachen',
      '1Englisch',
      '1Spanisch',
      '2Verben',
    ]);
  });

  it('expands subtrees and detects cycles', () => {
    expect(descendantIds(decks, '1').sort()).toEqual(['1', '2', '3', '4']);
    expect(expandDeckSelection(decks, ['2', '4', '5']).sort()).toEqual(['2', '4', '5']);
    expect(deckPath(decks, '4').map((x) => x.name)).toEqual(['Sprachen', 'Spanisch', 'Verben']);
    expect(wouldCreateCycle(decks, '1', '4')).toBe(true);
    expect(wouldCreateCycle(decks, '4', '3')).toBe(false);
    expect(wouldCreateCycle(decks, '4', null)).toBe(false);
  });
});

describe('postgrest helpers', () => {
  it('escapes search input', () => {
    expect(escapeLike('50%_a\\')).toBe('50\\%\\_a\\\\');
    expect(searchFilter(['front', 'back'], 'a,"b"')).toBe('front.ilike."%a,\\"b\\"%",back.ilike."%a,\\"b\\"%"');
    expect(inList(['x', 'y'])).toBe('("x","y")');
  });
});

describe('content', () => {
  it('renders markdown and sanitizes', () => {
    const html = renderContent('**fett** <script>alert(1)</script>[x](javascript:alert(1))', 'markdown');
    expect(html).toContain('<strong>fett</strong>');
    expect(html).not.toContain('script');
    expect(html).not.toContain('javascript:');
  });

  it('keeps media references and drops global styles', () => {
    const html = renderContent('<style>body{}</style><img src="media:d/a.png" onerror="x()">', 'html');
    expect(html).toBe('<img src="media:d/a.png">');
  });

  it('opens links in a new tab', () => {
    expect(renderContent('[a](https://x.org)', 'markdown')).toContain('target="_blank"');
  });

  it('creates plain-text previews', () => {
    expect(stripHtml('a<br>b&amp;c&nbsp;<b>d</b>')).toBe('a b&c d');
    expect(toPlainText('# Titel\n**fett** [link](http://x)', 'markdown')).toBe('Titel fett link');
    expect(toPlainText('x[sound:a.mp3]', 'html')).toBe('x');
    expect(toPlainText('abcdef', 'html', 4)).toBe('abc…');
  });
});

describe('misc', () => {
  it('makes safe, stable storage keys', () => {
    const k = storageKeyFor('Straße 1 (ü).JPG');
    expect(k).toMatch(/^[0-9a-f]{8}-Stra_e_1_u_\.JPG$/);
    expect(storageKeyFor('Straße 1 (ü).JPG')).toBe(k);
    expect(storageKeyFor('a.png')).not.toBe(storageKeyFor('a .png'));
  });

  it('parses tags', () => {
    expect(parseTags(' a, b  a,,c ')).toEqual(['a', 'b', 'c']);
  });

  it('parses delimited text', () => {
    expect(parseDelimited('a;"b;c"\r\n"x ""y""";"multi\nline"\n\n', ';')).toEqual([
      ['a', 'b;c'],
      ['x "y"', 'multi\nline'],
    ]);
    expect(detectDelimiter('a\tb\nc\td')).toBe('\t');
    expect(detectDelimiter('a;b,c\nd;e')).toBe(';');
    expect(
      rowsToCards(
        [
          ['F', 'B', 'T'],
          ['1', '2', 'x y'],
          ['', '', ''],
        ],
        { deckId: 'd', format: 'markdown', hasHeader: true, frontCol: 0, backCol: 1, tagsCol: 2 },
      ),
    ).toEqual([{ deck_id: 'd', front: '1', back: '2', content_format: 'markdown', tags: ['x', 'y'] }]);
  });
});
