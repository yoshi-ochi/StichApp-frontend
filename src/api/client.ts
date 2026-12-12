import type {
  AnalysisRequest,
  AnalysisResponse,
  AutoPunchOptions,
  AutoPunchResponse,
  ImportPesResponse,
  ExportRequest,
  CutlineRequest,
  CutlineResponse,
  ExportResponse,
  GenerateRequest,
  PlanResponse,
  GenerateResponse,
} from '../types/embroidery'
import type { ThreadInfo } from '../threads'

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

async function upload<T>(path: string, form: FormData): Promise<T> {
  // Content-Type はブラウザに multipart 境界付きで付けさせる
  const res = await fetch(`${BASE_URL}${path}`, { method: 'POST', body: form })
  if (!res.ok) {
    let msg = await res.text()
    try {
      msg = (JSON.parse(msg) as { detail?: string }).detail ?? msg
    } catch {
      /* JSON でなければそのまま */
    }
    throw new Error(`API ${res.status}: ${msg}`)
  }
  return res.json() as Promise<T>
}

export const api = {
  health: () => request<{ status: string; version: string }>('/api/health'),
  threads: () => request<ThreadInfo[]>('/api/threads'),
  generateStitches: (body: GenerateRequest) =>
    request<GenerateResponse>('/api/stitches/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  analysis: (body: AnalysisRequest) =>
    request<AnalysisResponse>('/api/analysis', { method: 'POST', body: JSON.stringify(body) }),
  cutline: (body: CutlineRequest) =>
    request<CutlineResponse>('/api/cutline', { method: 'POST', body: JSON.stringify(body) }),
  plan: (body: ExportRequest) =>
    request<PlanResponse>('/api/export/plan', { method: 'POST', body: JSON.stringify(body) }),
  exportPes: (body: ExportRequest) =>
    request<ExportResponse>('/api/export/pes', { method: 'POST', body: JSON.stringify(body) }),
  importPes: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return upload<ImportPesResponse>('/api/import/pes', form)
  },
  autopunch: (file: File, mmPerPx: number, opt: AutoPunchOptions) => {
    const form = new FormData()
    form.append('file', file)
    form.append('mm_per_px', String(mmPerPx))
    for (const [k, v] of Object.entries(opt)) form.append(k, String(v))
    return upload<AutoPunchResponse>('/api/autopunch', form)
  },
}
