import { useEffect, useRef } from 'react'

/**
 * Global shortcut helper. Ignores events fired inside inputs/textareas unless
 * `allowInInputs` is set, so typing a question never triggers commands.
 */
export function useHotkeys(
  map: Record<string, (event: KeyboardEvent) => void>,
  options: { allowInInputs?: boolean } = {},
) {
  const ref = useRef(map)
  ref.current = map

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const editing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      if (editing && !options.allowInInputs) return

      const parts: string[] = []
      if (event.metaKey || event.ctrlKey) parts.push('mod')
      if (event.altKey) parts.push('alt')
      if (event.shiftKey) parts.push('shift')
      const key = event.key.toLowerCase()
      parts.push(key)
      const combo = parts.join('+')

      const handlerFn = ref.current[combo] ?? ref.current[event.key]
      if (handlerFn) {
        event.preventDefault()
        handlerFn(event)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [options.allowInInputs])
}
