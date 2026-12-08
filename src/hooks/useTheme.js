import { useSyncExternalStore } from 'react'

const THEME_STORAGE_KEY = 'roadguard.theme'
const RIPPLE_DURATION_MS = 520
const RIPPLE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'

let activeTransition = null
const listeners = new Set()

function readInitialTheme() {
  if (typeof window === 'undefined') return 'dark'
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === 'dark' || stored === 'light') return stored
  } catch {
    // Restricted storage falls back to default dark orange theme.
  }
  return 'dark'
}

export function applyDocumentTheme(theme) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.setAttribute('data-theme', theme)
  root.setAttribute('data-accent', 'orange')
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
}

export function themeOriginFromEvent(event) {
  if (!event) return undefined
  if (
    typeof event.clientX === 'number' &&
    typeof event.clientY === 'number' &&
    (event.clientX !== 0 || event.clientY !== 0)
  ) {
    return { x: event.clientX, y: event.clientY }
  }
  const el = event.currentTarget
  if (el && typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }
  return undefined
}

function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function runRadialThemeTransition(nextTheme, commit, origin) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    commit()
    return
  }
  if (typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
    commit()
    return
  }

  try {
    activeTransition?.skipTransition?.()
  } catch {
    // Ignore already-finished transition.
  }

  const x = origin?.x ?? Math.max(0, window.innerWidth - 120)
  const y = origin?.y ?? 28
  const maxRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  )

  const root = document.documentElement
  root.classList.add('rg-theme-transitioning')
  root.setAttribute('data-theme-transition', nextTheme)

  let transition
  try {
    transition = document.startViewTransition(() => {
      commit()
    })
    activeTransition = transition
  } catch {
    root.classList.remove('rg-theme-transitioning')
    root.removeAttribute('data-theme-transition')
    commit()
    return
  }

  void transition.ready
    .then(() => {
      if (typeof root.animate !== 'function') return
      root.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${maxRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: RIPPLE_DURATION_MS,
          easing: RIPPLE_EASING,
          pseudoElement: '::view-transition-new(root)',
        }
      )
    })
    .catch(() => {
      // Transition skipped or aborted cleanly.
    })

  void transition.finished.finally(() => {
    if (activeTransition === transition) activeTransition = null
    root.classList.remove('rg-theme-transitioning')
    root.removeAttribute('data-theme-transition')
  })
}

let currentTheme = readInitialTheme()
if (typeof document !== 'undefined') {
  applyDocumentTheme(currentTheme)
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot() {
  return currentTheme
}

export function setTheme(nextTheme, origin) {
  const normalized = nextTheme === 'light' ? 'light' : 'dark'
  const commit = () => {
    currentTheme = normalized
    applyDocumentTheme(normalized)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized)
    } catch {
      // Ignore storage errors in restricted contexts.
    }
    listeners.forEach((l) => l())
  }
  if (currentTheme === normalized) {
    commit()
    return
  }
  runRadialThemeTransition(normalized, commit, origin)
}

export function toggleTheme(origin) {
  setTheme(currentTheme === 'dark' ? 'light' : 'dark', origin)
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, () => 'dark')
  return { theme, setTheme, toggleTheme }
}
