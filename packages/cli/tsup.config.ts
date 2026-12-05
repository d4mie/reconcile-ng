import { defineConfig } from 'tsup';

// The engine is bundled in so the published CLI has zero runtime dependencies.
export default defineConfig({
  entry: ['src/cli.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  clean: true,
  noExternal: ['@reconcile-ng/engine'],
});
