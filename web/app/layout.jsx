import '@fontsource-variable/figtree/wght.css';
import '@fontsource-variable/literata/opsz.css';
import '@fontsource-variable/literata/opsz-italic.css';
import './globals.css';
import { ThemeScript } from '@/components/ThemeScript';
import { ToastProvider } from '@/components/Toast';

export const metadata = {
  title: { default: 'Intellinote', template: '%s | Intellinote' },
  description: 'Write notes together, in the same document, at the same time.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Shrinks the page when the keyboard opens, so the toolbar and dialogs stay in view.
  interactiveWidget: 'resizes-content',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
