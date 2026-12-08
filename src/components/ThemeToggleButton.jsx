import { Sun, Moon } from 'lucide-react'
import { useTheme, themeOriginFromEvent } from '../hooks/useTheme'

export default function ThemeToggleButton({ compact = false, className = '' }) {
  const { theme, toggleTheme } = useTheme()
  const isDark = theme === 'dark'

  return (
    <button
      type="button"
      data-testid="theme-toggle-btn"
      onClick={(e) => toggleTheme(themeOriginFromEvent(e))}
      title={isDark ? 'Chuyển sang giao diện Sáng (Light Mode)' : 'Chuyển sang giao diện Tối (Dark Mode)'}
      aria-label={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] hover:bg-[var(--hover-bg)] hover:border-[var(--border-strong)] text-[var(--foreground)] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
        compact ? 'h-8 px-2 text-xs' : 'h-8 px-2.5 text-xs'
      } ${className}`}
    >
      {isDark ? (
        <Sun className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" aria-hidden="true" />
      ) : (
        <Moon className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" aria-hidden="true" />
      )}
      {!compact && <span className="hidden lg:inline">{isDark ? 'Sáng' : 'Tối'}</span>}
    </button>
  )
}
