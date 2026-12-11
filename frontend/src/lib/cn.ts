type ClassValue = string | number | null | false | undefined | ClassValue[] | Record<string, boolean | null | undefined>

/** Tiny classname joiner (no dependency needed for this scope). */
export function cn(...values: ClassValue[]): string {
  const out: string[] = []
  const walk = (value: ClassValue) => {
    if (!value) return
    if (typeof value === 'string' || typeof value === 'number') {
      out.push(String(value))
      return
    }
    if (Array.isArray(value)) {
      value.forEach(walk)
      return
    }
    for (const [key, enabled] of Object.entries(value)) {
      if (enabled) out.push(key)
    }
  }
  values.forEach(walk)
  return out.join(' ')
}
