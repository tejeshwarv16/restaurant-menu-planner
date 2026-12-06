'use client';

import {Theme} from '@astryxdesign/core/theme';
import {AppShell} from '@astryxdesign/core/AppShell';
import {themes, defaultThemeSlug} from '../astryx-themes';

// AppShell holds every page to the screen height, so a page's Layout can pin its header and footer.
export function Providers({children}: {children: React.ReactNode}) {
  return (
    <Theme theme={themes[defaultThemeSlug]}>
      <AppShell>{children}</AppShell>
    </Theme>
  );
}
