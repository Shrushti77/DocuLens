/** Shared API types — mirror of the FastAPI responses in backend/main.py */

export type PipelineMode = 'full' | 'demo'

export interface Capabilities {
  mode: PipelineMode
  vision: boolean
  llamaparse: boolean
  llm_answers: boolean
  retrieval: boolean
  demo_fallback: boolean
  models: { vision: string; answer: string; embeddings: string }
  retrieval_config: {
    chunk_size: number
    chunk_overlap: number
    k: number
    weights: { faiss: number; bm25: number }
  }
}

export interface PageDetail {
  page: number
  visual: boolean
  images: number
  drawings: number
  chars: number
  has_caption: boolean
  error: string | null
}

export interface DocumentInfo {
  name: string
  pages: number
  chunks: number
  visual_pages: number[]
  parser: string
  vision_model: string | null
  upload_seconds: number
  warnings: string[]
  indexed_at: number
  pages_detail: PageDetail[]
  size_warning?: boolean
}

export interface RetrievedChunk {
  index: number
  page: number | null
  visual: boolean
  text: string
}

export interface AskTurn {
  id: string
  question: string
  answer: string
  mode: 'llm' | 'demo'
  model: string | null
  chunks: RetrievedChunk[]
  elapsed: number
  warnings: string[]
}

export interface SessionResponse {
  ready: boolean
  status: 'idle' | 'processing' | 'ready' | 'error'
  document: DocumentInfo | null
  progress: { stage: string; page?: number; total_pages?: number }
  capabilities: Capabilities
  history: AskTurn[]
  server_time: number
}

export interface UploadResponse {
  success: boolean
  chunks?: number
  document?: DocumentInfo
  capabilities?: Capabilities
  error?: string
}

export interface AskResponse {
  success: boolean
  result: string
  mode?: 'llm' | 'demo'
  model?: string | null
  chunks?: RetrievedChunk[]
  elapsed?: number
  warnings?: string[]
}
