import { useCallback, useLayoutEffect, useState } from 'react'

export type ColorTheme = 'dark' | 'light'

const STORAGE_KEY = 'doculens.theme.v2'

function readTheme(): ColorTheme {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    // Keep the paper-light default if storage is unavailable.
  }
  return 'light'
}

export function useTheme() {
  const [theme, setTheme] = useState<ColorTheme>(readTheme)

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute(
      'content',
      theme === 'dark' ? '#0a0f1d' : '#faf9f6',
    )
    try {
      window.localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      // Theme remains functional for this tab even when storage is blocked.
    }
  }, [theme])

  const toggleTheme = useCallback(() => {
    setTheme((current) => current === 'dark' ? 'light' : 'dark')
  }, [])

  return { theme, toggleTheme }
}
