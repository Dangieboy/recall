import type { ComponentType, SVGProps } from 'react';
import { t } from '../../i18n';
import { DecksIcon, ImportIcon, SettingsIcon, StatsIcon, StudyIcon } from './icons';

export interface NavItem {
  to: string;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/decks', label: t.nav.decks, Icon: DecksIcon },
  { to: '/study', label: t.nav.study, Icon: StudyIcon },
  { to: '/stats', label: t.nav.stats, Icon: StatsIcon },
  { to: '/import', label: t.nav.import, Icon: ImportIcon },
  { to: '/settings', label: t.nav.settings, Icon: SettingsIcon },
];
