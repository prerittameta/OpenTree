import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  // The theme tests read the stylesheets, which Vitest leaves empty unless asked.
  test: { environment: 'node', css: true },
});
