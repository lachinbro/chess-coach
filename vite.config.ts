import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  plugins: [react()],
  // Safari 16 is the oldest iPhone browser the engine supports.
  build: { target: 'safari16' },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 },
})
