import type { DocumentInfo } from './types'

export type DocumentAnnotation =
  | { id: string; page: number; kind: 'bookmark'; createdAt: number }
  | { id: string; page: number; kind: 'note'; text: string; createdAt: number; updatedAt: number }

const STORAGE_PREFIX = 'doculens.annotations.v1:'

export function documentAnnotationKey(document: Pick<DocumentInfo, 'name' | 'indexed_at'> | null): string | null {
  if (!document) return null
  return `${STORAGE_PREFIX}${encodeURIComponent(`${document.name}\u0000${document.indexed_at}`)}`
}

/** Remove local-only page references when their indexed PDF session is reset. */
export function clearDocumentAnnotations(document: Pick<DocumentInfo, 'name' | 'indexed_at'> | null): boolean {
  const key = documentAnnotationKey(document)
  if (!key) return true
  try {
    window.localStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}
