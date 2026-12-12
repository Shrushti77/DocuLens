import { useEffect, useRef } from 'react'

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

const activeDialogs: Array<{ token: symbol; element: HTMLElement | null }> = []

/** Manage focus for the topmost modal/page flow, optionally trapping focus for true modals. */
export function useDialogFocus<T extends HTMLElement = HTMLElement>(
  open: boolean,
  onClose?: () => void,
  closeOnEscape = true,
  trapFocus = true,
) {
  const dialogRef = useRef<T>(null)
  const closeRef = useRef(onClose)
  const tokenRef = useRef(Symbol('dialog'))

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const token = tokenRef.current
    activeDialogs.push({ token, element: dialog })
    dialog?.focus()

    const isTopmost = () => activeDialogs[activeDialogs.length - 1]?.token === token
    const getFocusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
      .filter((element) => element.getClientRects().length > 0 && !element.closest('[aria-hidden="true"]'))

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTopmost()) return
      if (event.key === 'Escape' && closeOnEscape) {
        event.preventDefault()
        event.stopImmediatePropagation()
        closeRef.current?.()
        return
      }
      if (!trapFocus || event.key !== 'Tab' || !dialog) return
      const focusable = getFocusable()
      if (!focusable.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === dialog || active === first || !dialog.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === dialog || active === last || !dialog.contains(active))) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      const index = activeDialogs.findIndex((entry) => entry.token === token)
      if (index >= 0) activeDialogs.splice(index, 1)
      const next = activeDialogs[activeDialogs.length - 1]?.element
      if (next?.isConnected) {
        if (previous?.isConnected && next.contains(previous)) previous.focus()
        else next.focus()
      } else if (previous?.isConnected) {
        previous.focus()
      }
    }
  }, [open, closeOnEscape, trapFocus])

  return dialogRef
}
