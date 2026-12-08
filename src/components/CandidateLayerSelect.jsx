import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search, X, Layers, Sparkles, HelpCircle } from 'lucide-react'
import { useFloatingPortal } from './useFloatingPortal'

/**
 * CandidateLayerSelect
 * ==============================================================================
 * Accessible, collision-aware Popover for candidate DXF centerline layer selection.
 * Rendered via React Portal into document.body to prevent clipping by ancestor
 * scroll containers (overflow-y-auto).
 * Displays:
 *   - Layer Name (monospace)
 *   - Entity count & total CAD length
 *   - ⭐ [Đề xuất] badge on high-confidence layers
 *   - Explanatory footnote clarifying total entity length vs chained centerline length
 *   - Event propagation safe: isolated trigger & listbox keyboard handlers
 */
export default function CandidateLayerSelect({
  candidateLayers = [],
  activeCenterlineLayer = null,
  onSelectLayer,
  disabled = false,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const searchInputRef = useRef(null)
  const listRef = useRef(null)

  const handleClose = useCallback(() => {
    setIsOpen(false)
  }, [])

  const { triggerRef, popoverRef, coords } = useFloatingPortal({
    isOpen,
    onClose: handleClose,
  })

  // Determine currently selected candidate object
  const currentSelection = useMemo(() => {
    if (activeCenterlineLayer) {
      return candidateLayers.find((c) => c.name === activeCenterlineLayer) || {
        name: activeCenterlineLayer,
        entityCount: '?',
        totalLengthMeters: '?',
        isRecommended: false,
      }
    }
    const rec = candidateLayers.find((c) => c.isRecommended)
    return rec || candidateLayers[0] || null
  }, [candidateLayers, activeCenterlineLayer])

  // Filter layers by search term
  const filteredLayers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return candidateLayers
    return candidateLayers.filter((c) => c.name.toLowerCase().includes(q))
  }, [candidateLayers, searchQuery])

  // Focus search when opened
  useEffect(() => {
    if (isOpen) {
      setHighlightedIndex(-1)
      setTimeout(() => {
        searchInputRef.current?.focus()
      }, 50)
    } else {
      setSearchQuery('')
    }
  }, [isOpen])

  // Keep highlighted item in view within the popover list
  useEffect(() => {
    if (highlightedIndex >= 0 && listRef.current) {
      const el = listRef.current.querySelector('[data-highlighted="true"]')
      if (el) {
        el.scrollIntoView({ block: 'nearest' })
      }
    }
  }, [highlightedIndex])

  // Keyboard activation on closed trigger button
  const handleTriggerKeyDown = (e) => {
    if (disabled) return
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setIsOpen(true)
    }
  }

  // Keyboard navigation inside popover listbox
  const handlePopoverKeyDown = (e) => {
    const total = filteredLayers.length

    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setIsOpen(false)
      triggerRef.current?.focus()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      e.stopPropagation()
      setHighlightedIndex((prev) => (prev + 1 >= total ? 0 : prev + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      setHighlightedIndex((prev) => (prev - 1 < 0 ? total - 1 : prev - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      if (highlightedIndex >= 0 && highlightedIndex < filteredLayers.length) {
        onSelectLayer(filteredLayers[highlightedIndex].name)
        setIsOpen(false)
        triggerRef.current?.focus()
      }
    }
  }

  if (!candidateLayers || candidateLayers.length === 0) {
    return null
  }

  return (
    <div className="relative w-full text-left">
      <div className="flex items-center justify-between gap-2 text-[12px] mb-1.5">
        <span className="font-bold text-[var(--foreground)] flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" />
          <span>Layer tim tuyến đề xuất:</span>
        </span>
        <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full border rg-badge-info font-bold whitespace-nowrap shrink-0">
          {candidateLayers.length} lớp phát hiện
        </span>
      </div>

      {/* Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Chọn layer tim tuyến DXF"
        className={`w-full p-2.5 rounded-xl bg-[var(--surface-raised)] border text-left flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
          isOpen
            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/20'
            : 'border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--hover-bg)]'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <div className="flex-1 min-w-0 pr-1">
          <div className="flex items-center gap-2">
            <span className="text-[12.5px] font-mono font-bold text-[var(--foreground)] truncate">
              {currentSelection?.name || 'Chưa chọn layer'}
            </span>
            {currentSelection?.isRecommended && (
              <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-md border rg-badge-accent flex items-center gap-1 whitespace-nowrap">
                <Sparkles className="w-2.5 h-2.5 shrink-0" />
                <span>Đề xuất</span>
              </span>
            )}
          </div>
          <div className="text-[11px] font-mono text-[var(--text-muted)] truncate mt-0.5 tabular-nums">
            {currentSelection?.totalLengthMeters}m CAD • {currentSelection?.entityCount} đối tượng
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <ChevronDown
            className={`w-4 h-4 text-[var(--text-muted)] transition-transform duration-200 ${
              isOpen ? 'rotate-180 text-[var(--accent-ink)]' : ''
            }`}
          />
        </div>
      </button>

      {/* Floating Popover Panel via React Portal */}
      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            role="listbox"
            tabIndex={-1}
            onKeyDown={handlePopoverKeyDown}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: `${coords.maxHeight}px`,
              zIndex: 9999,
            }}
            className="rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] shadow-[var(--shadow-floating)] overflow-hidden flex flex-col text-[var(--foreground)]"
          >
            {/* Top Search Input */}
            <div className="p-2 border-b border-[var(--border)] bg-[var(--surface-subtle)] shrink-0">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm kiếm theo tên layer DXF..."
                  className="rg-field w-full pl-8 pr-7 py-1.5 text-[12px]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 p-0.5 text-[var(--text-muted)] hover:text-[var(--foreground)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Technical Explanatory Note */}
            <div className="px-3 py-1.5 bg-[var(--surface-subtle)]/70 border-b border-[var(--border-subtle)] text-[10.5px] text-[var(--text-muted)] flex items-center gap-1.5 shrink-0">
              <HelpCircle className="w-3 h-3 text-[var(--accent-ink)] shrink-0" />
              <span className="truncate">
                Đối tượng: số nét CAD trong layer. Chiều dài: tổng các nét CAD rời.
              </span>
            </div>

            {/* Candidate Layer List */}
            <div
              ref={listRef}
              className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] overscroll-contain"
            >
              {filteredLayers.map((c, idx) => {
                const isSelected =
                  (activeCenterlineLayer && activeCenterlineLayer === c.name) ||
                  (!activeCenterlineLayer && c.isRecommended)
                const isHighlighted = highlightedIndex === idx

                return (
                  <div
                    key={c.name}
                    role="option"
                    aria-selected={isSelected}
                    data-highlighted={isHighlighted ? 'true' : undefined}
                    onClick={() => {
                      onSelectLayer(c.name)
                      setIsOpen(false)
                      triggerRef.current?.focus()
                    }}
                    className={`p-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[var(--selected-bg)] border-l-2 border-l-[var(--accent)]'
                        : isHighlighted
                        ? 'bg-[var(--hover-bg)]'
                        : 'hover:bg-[var(--row-hover)]'
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[12.5px] font-mono font-bold text-[var(--foreground)] truncate">
                          {c.name}
                        </span>
                        {c.isRecommended && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md border rg-badge-accent whitespace-nowrap shrink-0">
                            Đề xuất
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5 flex items-center gap-2 tabular-nums">
                        <span>{c.totalLengthMeters}m</span>
                        <span>•</span>
                        <span>{c.entityCount} đối tượng</span>
                        {c.score > 0 && (
                          <>
                            <span>•</span>
                            <span className="text-[var(--success)] font-semibold">Điểm: {c.score}</span>
                          </>
                        )}
                      </div>
                    </div>

                    {isSelected && (
                      <Check className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
                    )}
                  </div>
                )
              })}

              {filteredLayers.length === 0 && (
                <div className="p-4 text-center text-[12px] text-[var(--text-muted)]">
                  Không tìm thấy layer phù hợp.
                </div>
              )}
            </div>

            {/* Footer Reset to Auto */}
            <div className="p-2 border-t border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-between gap-2 text-[11.5px] shrink-0">
              <span className="text-[var(--text-muted)]">Chọn tự động theo điểm tin cậy:</span>
              <button
                type="button"
                onClick={() => {
                  onSelectLayer(null)
                  setIsOpen(false)
                  triggerRef.current?.focus()
                }}
                className="rg-btn px-2 py-1 text-[11px]"
              >
                Tự động chọn đề xuất
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
