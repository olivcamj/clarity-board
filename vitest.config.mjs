import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './vitest.setup.ts',
    // The Nest API has its own Jest suite: run it with `npm test` in src/api
    exclude: [...configDefaults.exclude, 'src/api/**'],
  },
})
