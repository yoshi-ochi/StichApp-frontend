import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      // 開発時はバックエンド(プライベートリポジトリ)をローカルで起動し、ここ経由で叩く
      '/api': 'http://localhost:8000',
    },
  },
})
