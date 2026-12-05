import type { NextConfig } from 'next';

const config: NextConfig = {
  // Static export: the app is plain HTML/JS with no server, so uploaded
  // files can only ever be processed in the browser.
  output: 'export',
  transpilePackages: ['@reconcile-ng/engine'],
  reactStrictMode: true,
  images: { unoptimized: true },
  basePath: process.env.NEXT_BASE_PATH || undefined,
};

export default config;
