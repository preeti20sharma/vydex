import { useColorScheme } from '@mui/material/styles';
import type { Decorator, Preview } from '@storybook/react';
import { useEffect, type ReactNode } from 'react';

import { ThemeRoot } from '../src/ThemeRoot';
import './storybook.css';

/** MUI owns the `.light` / `.dark` class on <html>; the toolbar just tells MUI which mode to use. */
function ModeSync({ mode, children }: { mode: 'light' | 'dark'; children: ReactNode }) {
  const { setMode } = useColorScheme();
  useEffect(() => setMode(mode), [mode, setMode]);
  return <>{children}</>;
}

const withTheme: Decorator = (Story, context) => (
  <ThemeRoot withToasts defaultMode="light">
    <ModeSync mode={context.globals.theme === 'dark' ? 'dark' : 'light'}>
      <div className="min-h-[200px] bg-bg p-6 text-text">
        <Story />
      </div>
    </ModeSync>
  </ThemeRoot>
);

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'Colour mode',
      toolbar: {
        title: 'Theme',
        icon: 'mirror',
        items: [
          { value: 'light', title: 'Light', icon: 'sun' },
          { value: 'dark', title: 'Dark', icon: 'moon' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'light' },
  parameters: {
    layout: 'fullscreen',
    controls: { expanded: true },
    backgrounds: { disable: true },
  },
  decorators: [withTheme],
};

export default preview;
