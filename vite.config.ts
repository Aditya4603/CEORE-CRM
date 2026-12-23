import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // index.html = the CRM; form.html and unsubscribe.html = small public pages.
  build: { rollupOptions: { input: ['index.html', 'form.html', 'unsubscribe.html'] } },
})
