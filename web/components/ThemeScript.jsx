'use client';

import { themeScript } from '@/lib/theme';

/**
 * The browser runs this from the server's HTML, before the first paint. React must not try to
 * run it again, so in the browser it is marked as plain data, which React leaves alone.
 */
export const ThemeScript = () => (
  <script
    type={typeof window === 'undefined' ? undefined : 'text/plain'}
    suppressHydrationWarning
    dangerouslySetInnerHTML={{ __html: themeScript }}
  />
);
