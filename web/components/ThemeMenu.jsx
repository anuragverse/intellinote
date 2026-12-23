'use client';

import { useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { readSetting, saveSetting } from '@/lib/settings';
import { Menu } from './Menu';

const THEMES = [['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'Same as device', Monitor]];

export function ThemeMenu({ className, children }) {
  const [theme, setTheme] = useState(() => readSetting('theme', 'system'));
  const Icon = THEMES.find(([name]) => name === theme)?.[2] ?? Monitor;

  return (
    <Menu
      className={className}
      label="Appearance"
      items={THEMES.map(([name, label, icon]) => ({
        label,
        icon,
        checked: theme === name,
        onSelect: () => {
          saveSetting('theme', name);
          setTheme(name);
          window.applyTheme?.();
        },
      }))}
    >
      <Icon size={16} aria-hidden /> {children}
    </Menu>
  );
}
