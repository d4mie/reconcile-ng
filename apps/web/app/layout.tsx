import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/inter';
import '@fontsource-variable/montserrat';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';

export const metadata: Metadata = {
  title: 'Reconcile NG',
  description: 'Reconcile Nigerian processor settlements, bank statements and ledgers in your browser.',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#05080a' },
    { media: '(prefers-color-scheme: light)', color: '#eef3f0' },
  ],
};

// Runs before first paint so the stored theme never flashes. Dark is the default.
const THEME_BOOTSTRAP = `(function(){try{var t=localStorage.getItem('rng-theme');document.documentElement.dataset.theme=t==='light'?'light':'dark'}catch(e){document.documentElement.dataset.theme='dark'}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body>
        <div className="backdrop" aria-hidden="true" />
        <div className="grain" aria-hidden="true" />
        <div className="letterbox" aria-hidden="true" />
        {children}
      </body>
    </html>
  );
}
