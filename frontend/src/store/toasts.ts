import { create } from 'zustand'

export type ToastTone = 'info' | 'success' | 'error' | 'warning'

export interface Toast {
  id: string
  title: string
  description?: string
  tone: ToastTone
  duration: number
}

interface ToastState {
  toasts: Toast[]
  push: (toast: Omit<Toast, 'id' | 'duration'> & { duration?: number }) => string
  dismiss: (id: string) => void
}

let counter = 0

export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  push: ({ tone = 'info', duration = 5000, ...rest }) => {
    counter += 1
    const id = `toast-${counter}`
    set((state) => ({
      toasts: [...state.toasts.slice(-3), { id, tone, duration, ...rest }],
    }))
    if (duration > 0) {
      window.setTimeout(() => {
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }))
      }, duration)
    }
    return id
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}))

export const toast = {
  info: (title: string, description?: string) =>
    useToasts.getState().push({ title, description, tone: 'info' }),
  success: (title: string, description?: string) =>
    useToasts.getState().push({ title, description, tone: 'success' }),
  error: (title: string, description?: string) =>
    useToasts.getState().push({ title, description, tone: 'error', duration: 7000 }),
  warning: (title: string, description?: string) =>
    useToasts.getState().push({ title, description, tone: 'warning', duration: 6500 }),
}
