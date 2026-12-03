'use client';

import MuiTab from '@mui/material/Tab';
import MuiTabs from '@mui/material/Tabs';
import type { ReactElement, ReactNode, SyntheticEvent } from 'react';

export interface TabItem<V extends string = string> {
  value: V;
  label: ReactNode;
  icon?: ReactElement;
  disabled?: boolean;
}

export interface TabsProps<V extends string = string> {
  items: TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  /** Used to build ids that tie each tab to its panel (`${idPrefix}-tab-${value}`). */
  idPrefix: string;
  'aria-label': string;
}

/** Scrollable tab strip. Pair each tab with a `<TabPanel>` using the same `idPrefix`. */
export function Tabs<V extends string>({
  items,
  value,
  onChange,
  idPrefix,
  ...aria
}: TabsProps<V>) {
  return (
    <MuiTabs
      value={value}
      onChange={(_e: SyntheticEvent, v: V) => onChange(v)}
      variant="scrollable"
      scrollButtons="auto"
      allowScrollButtonsMobile
      aria-label={aria['aria-label']}
      className="border-b border-border"
    >
      {items.map((t) => (
        <MuiTab
          key={t.value}
          value={t.value}
          label={t.label}
          icon={t.icon}
          iconPosition="start"
          disabled={t.disabled}
          id={`${idPrefix}-tab-${t.value}`}
          aria-controls={`${idPrefix}-panel-${t.value}`}
        />
      ))}
    </MuiTabs>
  );
}

export interface TabPanelProps {
  idPrefix: string;
  value: string;
  current: string;
  children: ReactNode;
}

export function TabPanel({ idPrefix, value, current, children }: TabPanelProps) {
  const hidden = value !== current;
  return (
    <div
      role="tabpanel"
      hidden={hidden}
      id={`${idPrefix}-panel-${value}`}
      aria-labelledby={`${idPrefix}-tab-${value}`}
      className="pt-6"
    >
      {hidden ? null : children}
    </div>
  );
}
