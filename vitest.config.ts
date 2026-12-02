import { defineConfig } from 'vitest/config';

process.loadEnvFile('.env.test');   // built into Node; no extra package needed

export default defineConfig({
  test: {
    setupFiles: ['test/setup.ts'],
    fileParallelism: false,
    env: { DATABASE_URL: process.env.DATABASE_URL! },
  },
});