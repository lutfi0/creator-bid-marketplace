import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Only the webhook signing file is taken from the workspace, and it is compiled into the bundle.
  noExternal: [/^@bidbrief\//],
});
