import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import { CONTENT_SECURITY_POLICY } from '../lib/csp';
import './tokens.css';
import './globals.css';

const SITE = 'https://d4mie.github.io/reconcile-ng/';
const DESCRIPTION = 'Match Paystack settlements, bank statements and a double-entry ledger in your browser. Find what is missing, doubled, short or stuck, in naira.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: 'Reconcile NG · payments reconciliation for Nigerian businesses',
  description: DESCRIPTION,
  applicationName: 'Reconcile NG',
  openGraph: {
    type: 'website',
    url: SITE,
    siteName: 'Reconcile NG',
    title: 'Reconcile NG',
    description: DESCRIPTION,
    images: [{ url: `${SITE}og.png`, width: 1200, height: 630, alt: 'Reconcile NG: net variance, exception buckets and a variance waterfall' }],
  },
  twitter: { card: 'summary_large_image', title: 'Reconcile NG', description: DESCRIPTION, images: [`${SITE}og.png`] },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#05070a' },
    { media: '(prefers-color-scheme: light)', color: '#f3f5f7' },
  ],
};

// Runs before first paint so the stored theme never flashes. Dark is the default.
const THEME_BOOTSTRAP = `(function(){try{var t=localStorage.getItem('rng-theme');document.documentElement.dataset.theme=t==='light'?'light':'dark'}catch(e){document.documentElement.dataset.theme='dark'}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <meta httpEquiv="Content-Security-Policy" content={CONTENT_SECURITY_POLICY} />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body>
        <div className="backdrop" aria-hidden="true" />
        <div className="grain" aria-hidden="true" />
        {children}
      </body>
    </html>
  );
}
