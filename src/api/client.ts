import type { GenerateRequest, GenerateResponse } from '../types/embroidery'

// 公開リポジトリなので秘密情報は置かない。接続先は環境変数のみで切り替える。
const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!res.ok) {
    throw new Error(`API ${res.status}: ${await res.text()}`)
  }
  return res.json() as Promise<T>
}

export const api = {
  health: () => request<{ status: string; version: string }>('/api/health'),
  generateStitches: (body: GenerateRequest) =>
    request<GenerateResponse>('/api/stitches/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
}
