// SPDX-License-Identifier: MPL-2.0
import { t } from './i18n.js';

export const SECTION_TAB_IDS = ['performance', 'buttons', 'sensor'] as const;
export type SectionTab = (typeof SECTION_TAB_IDS)[number];

export interface SectionTabDefinition {
  readonly id: SectionTab;
  readonly label: string;
}

export function sectionTabs(): readonly SectionTabDefinition[] {
  return [
    { id: 'performance', label: t('sections.performance') },
    { id: 'buttons', label: t('sections.buttons') },
    { id: 'sensor', label: t('sections.sensor') },
  ];
}
