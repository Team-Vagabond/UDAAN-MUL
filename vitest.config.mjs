import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// the same "@/..." paths the app uses
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
});
