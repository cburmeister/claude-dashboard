import { useCallback, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"

export type ThemeChoice = "system" | "light" | "dark"

const STORAGE_KEY = "theme"
const REVEAL_MS = 520
const darkQuery = matchMedia("(prefers-color-scheme: dark)")
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)")
const listeners = new Set<() => void>()

/** Control room is designed dark first: with no choice saved, the page is dark. */
const DEFAULT_THEME: ThemeChoice = "dark"

function read(): ThemeChoice {
  try {
    const t = localStorage.getItem(STORAGE_KEY)
    return t === "light" || t === "dark" || t === "system" ? t : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

let choice = read()

function apply() {
  const dark = choice === "dark" || (choice === "system" && darkQuery.matches)
  document.documentElement.classList.toggle("dark", dark)
  listeners.forEach(l => l())
}

darkQuery.addEventListener("change", () => choice === "system" && apply())

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const resolvedTheme = (): "light" | "dark" =>
  document.documentElement.classList.contains("dark") ? "dark" : "light"

/** The theme choice, and a setter that reveals the new theme as a circle grown from `origin`. */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, () => choice)
  const resolved = useSyncExternalStore(subscribe, resolvedTheme)
  const setTheme = useCallback((next: ThemeChoice, origin?: Element | null) => {
    const swap = () => {
      choice = next
      try {
        localStorage.setItem(STORAGE_KEY, next)
      } catch (e) {
        console.warn("theme not saved", e)
      }
      flushSync(apply)
    }
    if (!document.startViewTransition || reduceMotion.matches || !origin) return swap()
    const r = origin.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    document.startViewTransition(swap).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: REVEAL_MS, easing: "cubic-bezier(0.16, 1, 0.3, 1)", pseudoElement: "::view-transition-new(root)" },
      )
    })
  }, [])
  return { theme, resolved, setTheme }
}
