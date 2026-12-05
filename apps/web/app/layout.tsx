import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Reconcile NG',
  description: 'Reconcile Nigerian processor settlements, bank statements and ledgers in your browser.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
