import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { documentAnnotationKey, type DocumentAnnotation } from '../lib/documentAnnotations'
import type { DocumentInfo } from '../lib/types'

const MAX_ANNOTATIONS = 500
const MAX_NOTE_LENGTH = 2_000

function isAnnotation(value: unknown): value is DocumentAnnotation {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  if (
    typeof item.id !== 'string' ||
    !Number.isInteger(item.page) ||
    Number(item.page) < 1 ||
    typeof item.createdAt !== 'number'
  ) return false
  if (item.kind === 'bookmark') return true
  return item.kind === 'note' && typeof item.text === 'string' && typeof item.updatedAt === 'number'
}

function readAnnotations(key: string | null): DocumentAnnotation[] {
  if (!key) return []
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value.filter(isAnnotation).slice(0, MAX_ANNOTATIONS) : []
  } catch {
    return []
  }
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `note-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/**
 * Browser-local, version-bound bookmarks and notes. The backend never receives
 * these annotations; a re-index creates a new key so page references do not
 * silently carry over to a different version of the document.
 */
export function useDocumentAnnotations(document: DocumentInfo | null) {
  const key = useMemo(() => documentAnnotationKey(document), [document?.name, document?.indexed_at])
  const [entries, setEntries] = useState<DocumentAnnotation[]>([])
  const entriesRef = useRef<DocumentAnnotation[]>([])
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [storageWarning, setStorageWarning] = useState('')

  useEffect(() => {
    const next = readAnnotations(key)
    entriesRef.current = next
    setEntries(next)
    setLoadedKey(key)
    setStorageWarning('')
  }, [key])

  const commit = useCallback((update: (current: DocumentAnnotation[]) => DocumentAnnotation[]) => {
    if (!key || loadedKey !== key) return false
    const next = update(entriesRef.current)
      .sort((a, b) => a.page - b.page || b.createdAt - a.createdAt)
      .slice(0, MAX_ANNOTATIONS)
    entriesRef.current = next
    setEntries(next)
    try {
      window.localStorage.setItem(key, JSON.stringify(next))
      setStorageWarning('')
    } catch {
      setStorageWarning('Browser storage is unavailable or full. These changes may not persist after you leave.')
    }
    return true
  }, [key, loadedKey])

  const visibleEntries = loadedKey === key ? entries : []

  const isBookmarked = useCallback((page: number) =>
    visibleEntries.some((entry) => entry.kind === 'bookmark' && entry.page === page),
  [visibleEntries])

  const toggleBookmark = useCallback((page: number): boolean => {
    if (!key || loadedKey !== key || !Number.isInteger(page) || page < 1) return false
    const exists = entriesRef.current.some((entry) => entry.kind === 'bookmark' && entry.page === page)
    commit((current) => exists
      ? current.filter((entry) => !(entry.kind === 'bookmark' && entry.page === page))
      : [...current, { id: newId(), page, kind: 'bookmark', createdAt: Date.now() }])
    return !exists
  }, [key, loadedKey, commit])

  const addNote = useCallback((page: number, text: string): boolean => {
    const value = text.trim().slice(0, MAX_NOTE_LENGTH)
    if (!value || !key || loadedKey !== key || !Number.isInteger(page) || page < 1) return false
    return commit((current) => [
      { id: newId(), page, kind: 'note', text: value, createdAt: Date.now(), updatedAt: Date.now() },
      ...current,
    ])
  }, [key, loadedKey, commit])

  const updateNote = useCallback((id: string, text: string): void => {
    const value = text.slice(0, MAX_NOTE_LENGTH)
    commit((current) => current.map((entry) =>
      entry.id === id && entry.kind === 'note'
        ? { ...entry, text: value, updatedAt: Date.now() }
        : entry,
    ))
  }, [commit])

  const remove = useCallback((id: string): void => {
    commit((current) => current.filter((entry) => entry.id !== id))
  }, [commit])

  return {
    entries: visibleEntries,
    storageWarning,
    isBookmarked,
    toggleBookmark,
    addNote,
    updateNote,
    remove,
  }
}
