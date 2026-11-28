import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { jungcheckAi } from './ai/vitePlugin.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), jungcheckAi()],
})
