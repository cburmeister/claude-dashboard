import { useCallback, useSyncExternalStore } from "react"

/**
 * shadcn's component styles, applied live: each style's card and button shapes, spacing and
 * shadows are set from index.css by `data-ui-style` on <html>. The components on disk are
 * the base-nova ones; the others are matched to their registry classes, not regenerated.
 */
export const UI_STYLES = [
  { value: "nova", label: "Nova", note: "Compact" },
  { value: "vega", label: "Vega", note: "Classic" },
  { value: "maia", label: "Maia", note: "Soft and round" },
  { value: "lyra", label: "Lyra", note: "Boxy and sharp" },
  { value: "mira", label: "Mira", note: "Dense" },
  { value: "luma", label: "Luma", note: "Round, floating" },
  { value: "sera", label: "Sera", note: "Square, editorial" },
  { value: "rhea", label: "Rhea", note: "Soft cards" },
] as const

export type UiStyle = (typeof UI_STYLES)[number]["value"]

const STORAGE_KEY = "ui-style"
const listeners = new Set<() => void>()
const isStyle = (v: unknown): v is UiStyle => UI_STYLES.some(s => s.value === v)

function read(): UiStyle {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return isStyle(v) ? v : "nova"
  } catch {
    return "nova"
  }
}

let current = read()

export function useUiStyle() {
  const style = useSyncExternalStore(cb => {
    listeners.add(cb)
    return () => listeners.delete(cb)
  }, () => current)
  const setStyle = useCallback((next: UiStyle) => {
    current = next
    document.documentElement.dataset.uiStyle = next
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch (e) {
      console.warn("style not saved", e)
    }
    listeners.forEach(l => l())
  }, [])
  return { style, setStyle }
}
