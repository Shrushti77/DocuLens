/**
 * Thin typed client for the DocuLens FastAPI backend.
 *
 * Uses relative URLs so the same bundle works behind the Vite dev proxy and
 * behind FastAPI in production. Every call surfaces *real* HTTP status codes;
 * nothing here fabricates a response.
 */

import type {
  AskResponse,
  AskTurn,
  CompareResponse,
  ExtractionResponse,
  SessionResponse,
  UploadResponse,
} from './types'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
    this.name = 'ApiError'
  }
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // FastAPI validation errors and proxy failures can be non-JSON
    if (!res.ok) throw new ApiError(text.slice(0, 300) || res.statusText, res.status)
    throw new ApiError('The server returned an unexpected response.', res.status)
  }
  if (!res.ok) {
    const payload = data as { error?: string; result?: string; detail?: unknown } | null
    const detail =
      payload?.error ??
      payload?.result ??
      (typeof payload?.detail === 'string'
        ? payload.detail
        : Array.isArray(payload?.detail)
          ? 'The request was rejected by the server.'
          : null)
    throw new ApiError(detail ?? `Request failed (${res.status})`, res.status)
  }
  return data as T
}

export async function checkSession(signal?: AbortSignal): Promise<SessionResponse> {
  const res = await fetch('/check-session', { signal, cache: 'no-store' })
  return parse<SessionResponse>(res)
}

export async function uploadPdf(
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<UploadResponse> {
  const body = new FormData()
  body.append('file', file, file.name)

  // XHR (not fetch) because it reports real upload progress for large PDFs.
  return new Promise<UploadResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/upload-pdf')
    xhr.responseType = 'text'

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100))
      }
    }
    xhr.onerror = () => reject(new ApiError('Could not reach the DocuLens server.', 0))
    xhr.onabort = () => reject(new ApiError('Upload cancelled.', 0))
    xhr.onload = () => {
      let payload: UploadResponse | null = null
      try {
        payload = xhr.responseText ? (JSON.parse(xhr.responseText) as UploadResponse) : null
      } catch {
        reject(new ApiError('The server returned an invalid response.', xhr.status))
        return
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload?.success) {
        if (onProgress) onProgress(100)
        resolve(payload)
      } else {
        reject(
          new ApiError(
            payload?.error ?? `Upload failed (${xhr.status})`,
            xhr.status,
          ),
        )
      }
    }
    if (signal) {
      signal.addEventListener('abort', () => xhr.abort(), { once: true })
    }
    xhr.send(body)
  })
}

export async function askQuestion(question: string, signal?: AbortSignal): Promise<AskResponse> {
  const body = new FormData()
  body.append('question', question)
  const res = await fetch('/ask', { method: 'POST', body, signal })
  return parse<AskResponse>(res)
}

export async function extractFields(
  fields: string[],
  signal?: AbortSignal,
): Promise<ExtractionResponse> {
  const res = await fetch('/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
    signal,
  })
  return parse<ExtractionResponse>(res)
}

export async function comparePdf(file: File, signal?: AbortSignal): Promise<CompareResponse> {
  const body = new FormData()
  body.append('file', file, file.name)
  const res = await fetch('/compare-pdf', { method: 'POST', body, signal })
  return parse<CompareResponse>(res)
}

export async function clearConversation(): Promise<{ success: boolean; error?: string }> {
  const res = await fetch('/clear-conversation', { method: 'POST' })
  return parse<{ success: boolean; error?: string }>(res)
}

export async function resetSession(): Promise<{ success: boolean; error?: string }> {
  const res = await fetch('/reset-session', { method: 'POST' })
  return parse<{ success: boolean; error?: string }>(res)
}

export type { AskTurn }
