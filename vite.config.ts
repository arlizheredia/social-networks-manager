import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

// GitHub Pages sirve el proyecto en https://<usuario>.github.io/social-networks-manager/
// En desarrollo (bun dev) se usa la raíz.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/social-networks-manager/' : '/',
  // React Compiler (React 19): memoriza componentes y valores automáticamente, sin useMemo/useCallback a mano;
  // los componentes que no cumplan las reglas de React se dejan tal cual
  plugins: [react({ babel: { plugins: ['babel-plugin-react-compiler'] } }), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: false },
}))
