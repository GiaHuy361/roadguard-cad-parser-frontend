import { lazy, Suspense, useEffect, useState } from 'react'
import { useRoute } from './navigation'
import LandingPage from './landing/LandingPage'

// Studio được nạp khi cần để Landing Page tải nhanh.
const StudioApp = lazy(() => import('./App.jsx'))

const TITLES = {
  landing: 'HOÀNG HẢI — CAD & GIS STUDIO',
  studio: 'CAD & GIS STUDIO — Không gian làm việc kỹ thuật',
}

function StudioFallback() {
  return (
    <div
      role="status"
      className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[var(--background)] text-[var(--text-secondary)] text-[13px]"
    >
      <span className="w-5 h-5 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
      <span>Đang tải không gian làm việc…</span>
    </div>
  )
}

export default function AppRouter() {
  const route = useRoute()
  // Sau lần mở đầu tiên, giữ Studio ở trạng thái mounted (chỉ ẩn) để không mất dữ liệu phiên.
  const [studioMounted, setStudioMounted] = useState(route === 'studio')

  useEffect(() => {
    document.title = TITLES[route] || TITLES.landing
    if (route === 'studio') {
      setStudioMounted(true)
      // MapLibre / DXF viewer cần đo lại kích thước khi container hiện trở lại.
      const t = setTimeout(() => window.dispatchEvent(new Event('resize')), 60)
      return () => clearTimeout(t)
    }
  }, [route])

  return (
    <>
      <div hidden={route !== 'landing'} className="w-full h-full">
        <LandingPage />
      </div>
      {studioMounted && (
        <div hidden={route !== 'studio'} className="w-full h-full">
          <Suspense fallback={<StudioFallback />}>
            <StudioApp />
          </Suspense>
        </div>
      )}
    </>
  )
}
