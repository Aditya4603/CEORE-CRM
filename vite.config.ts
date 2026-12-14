import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // index.html = the CRM; form.html = the small public page for web forms.
  build: { rollupOptions: { input: ['index.html', 'form.html'] } },
})
