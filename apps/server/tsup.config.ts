import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts', 'src/setup.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // The workspace packages are TypeScript source, so they are compiled into the bundle.
  noExternal: [/^@bidbrief\//],
});
