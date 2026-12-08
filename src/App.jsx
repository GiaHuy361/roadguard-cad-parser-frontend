import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import toast, { Toaster } from 'react-hot-toast'
import Sidebar from './components/Sidebar'
import RightInspectorPanel from './components/RightInspectorPanel'
import CadMap from './components/CadMap'
import CadViewer from './components/CadViewer'
import RoadGuardDraftExportModal from './components/RoadGuardDraftExportModal'
import ThemeToggleButton from './components/ThemeToggleButton'
import BrandLogo from './components/BrandLogo'
import { downloadExcelReport } from './utils/excelExporter'
import { linkHandler } from './navigation'
import {
  enrichGeoJsonWithEngineeringFeatures,
  normalizeRoadParams,
} from './utils/roadEngineeringBuilder'
import {
  Map,
  Database,
  Compass,
  Satellite,
  FileSpreadsheet,
  PanelLeftOpen,
  PanelLeftClose,
  PanelRightOpen,
  PanelRightClose,
  CheckCircle2,
  Copy,
  Check,
  Download,
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  ChevronLeft,
} from 'lucide-react'

/* ─── Primary Studio Workspace Tabs ───────────────────────────── */
const TABS = [
  { id: 'map', icon: Map, label: 'Bản đồ GIS' },
  { id: 'cad', icon: Compass, label: 'CAD 2D' },
  { id: 'json', icon: Database, label: 'GeoJSON' },
]

export default function App() {
  const [geoJsonData, setGeoJsonData] = useState(null)
  const [analyticsData, setAnalyticsData] = useState(null)
  const [roadOverlay, setRoadOverlay] = useState(null)
  const [rawDxfFile, setRawDxfFile] = useState(null)
  const [cadStats, setCadStats] = useState(null)
  const [mapStyle, setMapStyle] = useState('satellite')
  const [showGeometry, setShowGeometry] = useState(true)
  const [showVertices, setShowVertices] = useState(false)
  const [showCenterline, setShowCenterline] = useState(true)
  const [showRoadSurface, setShowRoadSurface] = useState(true)
  const [showEdges, setShowEdges] = useState(true)
  const [showStations, setShowStations] = useState(true)
  const [showSlabs, setShowSlabs] = useState(true)
  const [showSlabLabels, setShowSlabLabels] = useState(false)
  const [completedSegments, setCompletedSegments] = useState([])
  const [focusedSegment, setFocusedSegment] = useState(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [inspectorCollapsed, setInspectorCollapsed] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 1280 : false
  )
  const [customCadFeatures, setCustomCadFeatures] = useState([])
  const [inspectorBridge, setInspectorBridge] = useState({
    cadLayerStats: [],
    cadLayerVisibility: {},
    loadingLayers: {},
    selectedCadLayer: '',
    centralMeridian: '105.75',
    scaleFactor: '0.9999',
    axisOrder: 'AUTO',
    sourceDataKind: 'cad',
    crsConfigured: true,
    isLoading: false,
    onToggleCadLayer: null,
    onToggleAllCadLayers: null,
    onSelectCadLayerForParse: null,
    onRecomputeWidth: null,
  })

  const [roadParams, setRoadParams] = useState({
    segmentLength: '100',
    roadWidth: '7.0',
    slabLength: '4.0',
    laneCount: '2',
    slabThicknessCentimeters: '',
    contractionJointSpacingMeters: '',
    expansionJointSpacingMeters: '',
    expansionJointGapMillimeters: '',
    dxfBtxmExtraction: null,
    dxfGeometryExtraction: null,
  })

  // Responsive auto-collapse of Right Inspector at <= 1360px so Center Viewport stays dominant
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth <= 1360) {
        setInspectorCollapsed(true)
      } else if (window.innerWidth >= 1400) {
        setInspectorCollapsed(false)
      }
    }
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const [isCrsStale, setIsCrsStale] = useState(false)
  const [crsLifecycleState, setCrsLifecycleState] = useState('VALID_APPLIED')
  const [appliedCrsConfig, setAppliedCrsConfig] = useState(null)
  const [drawingLoadId, setDrawingLoadId] = useState(null)
  const loadCounterRef = useRef(0)

  const handleCadFileChange = useCallback((file) => {
    setRawDxfFile(file)
    setGeoJsonData(null)
    setDrawingLoadId(null)
    setAnalyticsData(null)
    setRoadOverlay(null)
    setCadStats(null)
    setCompletedSegments([])
    setFocusedSegment(null)
    setCustomCadFeatures([])
    setAppliedCrsConfig(null)
    setIsCrsStale(false)
  }, [])

  const handleDataLoaded = useCallback((data) => {
    if (data) {
      loadCounterRef.current += 1
      const nextId =
        data.drawingLoadId ||
        `studio-draw-load-${loadCounterRef.current}-${Date.now()}`
      setDrawingLoadId(nextId)
      setGeoJsonData({
        ...data,
        drawingLoadId: nextId,
      })
    } else {
      setDrawingLoadId(null)
      setGeoJsonData(null)
    }
  }, [])

  const [activeTab, setActiveTab] = useState('map')
  const [copied, setCopied] = useState(false)
  const [showFullJson, setShowFullJson] = useState(false)
  const [coordDisplayMode, setCoordDisplayMode] = useState('DUAL')
  const [showRoadGuardDraftModal, setShowRoadGuardDraftModal] = useState(false)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.__openRoadGuardDraftModal = () => setShowRoadGuardDraftModal(true)
    }
  }, [])

  const isLive = !!(geoJsonData || analyticsData)

  // Single Source of Truth: synchronized GeoJSON and engineering metrics across Map, Profile, GeoJSON tab, and Excel
  const { enrichedGeoJson, metrics: ssotMetrics } = useMemo(() => {
    if (!geoJsonData) return { enrichedGeoJson: null, metrics: null }
    return enrichGeoJsonWithEngineeringFeatures(
      geoJsonData,
      roadParams,
      customCadFeatures,
      completedSegments
    )
  }, [geoJsonData, roadParams, customCadFeatures, completedSegments])

  const exportGeoJson = enrichedGeoJson || geoJsonData
  const normalizedParams = useMemo(
    () => normalizeRoadParams(roadParams),
    [roadParams]
  )
  const isSurfaceAreaProvisional = Boolean(ssotMetrics?.isSurfaceAreaProvisional)
  const analyzedRoadWidth = ssotMetrics?.analyzedRoadWidth ?? null

  const isWgs84Source =
    inspectorBridge.sourceDataKind === 'wgs84' ||
    exportGeoJson?.sourceDataKind === 'WGS84_IMPORT'

  const getExportBlockedReason = (targetFormat = 'all') => {
    if (crsLifecycleState === 'ANALYZING') {
      return 'Hệ thống đang phân tích bản vẽ CAD. Vui lòng chờ quá trình hoàn tất trước khi xuất dữ liệu.'
    }
    if (isSurfaceAreaProvisional) {
      return `Bề rộng mặt đường đã đổi (${analyzedRoadWidth != null ? `${analyzedRoadWidth}m` : 'Chưa dựng'} → ${normalizedParams.roadWidth}m). Vui lòng bấm Cập Nhật & Dựng Lại Mặt Đường trước khi xuất dữ liệu chính thức.`
    }
    if (normalizedParams.pavementDesign && !normalizedParams.pavementDesign.valid) {
      return normalizedParams.pavementDesign.errors[0]
    }
    // If source is already WGS-84, pure GeoJSON export does not require VN-2000 CRS
    if (isWgs84Source && targetFormat === 'geojson') {
      return null
    }
    if (crsLifecycleState === 'UNCONFIGURED') {
      return 'Hệ quy chiếu VN-2000 chưa được cấu hình. Vui lòng chọn L₀ và phân tích trước khi xuất dữ liệu.'
    }
    if (crsLifecycleState === 'INVALID_CONFIG') {
      return 'Tham số CRS không hợp lệ (L₀ phải từ 100° đến 112°). Vui lòng cấu hình lại trước khi xuất dữ liệu.'
    }
    if (isCrsStale) {
      return 'Cấu hình CRS đã thay đổi (STALE). Vui lòng bấm Phân Tích Lại trước khi xuất dữ liệu.'
    }
    return null
  }

  const isGeoJsonExportBlocked = Boolean(getExportBlockedReason('geojson'))
  const isExcelExportBlocked = Boolean(getExportBlockedReason('excel'))
  const isDraftExportBlocked = Boolean(getExportBlockedReason('draft'))
  const isExportBlocked = isExcelExportBlocked

  const layerVisibility = useMemo(
    () => ({
      surface: showRoadSurface,
      slabs: showSlabs,
      slabLabels: showSlabLabels,
      centerline: showCenterline,
      edges: showEdges,
      stations: showStations,
      vertices: showVertices,
    }),
    [
      showRoadSurface,
      showSlabs,
      showSlabLabels,
      showCenterline,
      showEdges,
      showStations,
      showVertices,
    ]
  )

  const handleToggleGisLayer = useCallback((layerKey) => {
    switch (layerKey) {
      case 'surface':
        setShowRoadSurface((v) => !v)
        break
      case 'slabs':
        setShowSlabs((v) => !v)
        break
      case 'slabLabels':
        setShowSlabLabels((v) => !v)
        break
      case 'centerline':
        setShowCenterline((v) => !v)
        break
      case 'edges':
        setShowEdges((v) => !v)
        break
      case 'stations':
        setShowStations((v) => !v)
        break
      case 'vertices':
        setShowVertices((v) => !v)
        break
      default:
        break
    }
  }, [])

  const handleToggleSegment = useCallback((segId) => {
    setCompletedSegments((prev) => {
      const current = Array.isArray(prev) ? prev : []
      return current.includes(segId)
        ? current.filter((id) => id !== segId)
        : [...current, segId]
    })
  }, [])

  const handleFocusSegmentById = useCallback((segId) => {
    setActiveTab('map')
    setFocusedSegment({ id: segId, timestamp: Date.now() })
  }, [])

  const handleCopyGeoJson = () => {
    if (!exportGeoJson) return
    const blockedReason = getExportBlockedReason('geojson')
    if (blockedReason) {
      toast.error(blockedReason, { duration: 5000 })
      return
    }
    const text = JSON.stringify(exportGeoJson, null, 2)
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true)
        toast.success('Đã sao chép toàn bộ GeoJSON (RFC 7946) vào Clipboard!')
        setTimeout(() => setCopied(false), 2000)
      })
      .catch(() => {
        toast.error(
          'Không thể sao chép tự động, vui lòng bôi đen và bấm Ctrl+C'
        )
      })
  }

  const handleDownloadGeoJsonFile = () => {
    if (!exportGeoJson) return
    const blockedReason = getExportBlockedReason('geojson')
    if (blockedReason) {
      toast.error(blockedReason, { duration: 5000 })
      return
    }
    const blob = new Blob([JSON.stringify(exportGeoJson, null, 2)], {
      type: 'application/geo+json;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'CAD_GIS_Studio_Corridor_RFC7946.geojson'
    a.click()
    URL.revokeObjectURL(url)
    toast.success('Đã tải tệp GeoJSON chuẩn RFC 7946!')
  }

  const handleQuickExcel = async () => {
    if (!exportGeoJson && !analyticsData) return
    const blockedReason = getExportBlockedReason('excel')
    if (blockedReason) {
      toast.error(blockedReason, { duration: 5000 })
      return
    }
    await downloadExcelReport({
      geoJsonData: exportGeoJson,
      analyticsData: ssotMetrics || analyticsData,
      roadParams: normalizedParams,
    })
  }

  const vertexCount = useMemo(() => {
    if (!geoJsonData?.features) return 0
    return geoJsonData.features.reduce((acc, f) => {
      const coords = f.geometry?.coordinates
      if (!coords) return acc
      if (typeof coords[0] === 'number') return acc + 1
      if (Array.isArray(coords[0]) && typeof coords[0][0] === 'number')
        return acc + coords.length
      if (Array.isArray(coords[0]) && Array.isArray(coords[0][0])) {
        return acc + coords.reduce((sum, ring) => sum + ring.length, 0)
      }
      return acc
    }, 0)
  }, [geoJsonData])

  const formattedJsonPreview = useMemo(() => {
    if (!exportGeoJson) return ''
    const full = JSON.stringify(exportGeoJson, null, 2)
    if (showFullJson || full.length <= 45000) return full
    return (
      full.slice(0, 45000) +
      `\n\n/* ... Đã rút gọn hiển thị để tối ưu hiệu năng (${(full.length / 1024).toFixed(1)} KB tổng cộng). Bấm "Hiển thị toàn bộ" hoặc "Tải Tệp" để xem đầy đủ 100% ... */`
    )
  }, [exportGeoJson, showFullJson])

  const totalLengthVal = Number(
    ssotMetrics?.totalLengthMeters ?? analyticsData?.totalLengthMeters ?? 0
  )
  const finiteOrNull = (v) =>
    v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null
  // Diện tích danh nghĩa chỉ có khi đủ L và B; diện tích hình học chỉ có khi tính từ polygon.
  const nominalAreaVal =
    finiteOrNull(ssotMetrics?.nominalAreaSqm) ??
    (totalLengthVal > 0 && normalizedParams.roadWidth != null
      ? Number((totalLengthVal * normalizedParams.roadWidth).toFixed(2))
      : null)
  const surfaceAreaVal = finiteOrNull(ssotMetrics?.surfaceAreaSqm)
  const NO_DATA = 'Chưa có dữ liệu'
  const fmtArea = (v) =>
    v == null ? NO_DATA : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}m²`

  return (
    <div className="flex flex-col w-screen h-screen overflow-hidden bg-[var(--background)] text-[var(--foreground)] font-sans antialiased select-none">
      {/* ── 1. Top Studio Header (RoadGuard Topbar Holo) ── */}
      <header className="rg-topbar-holo h-[54px] shrink-0 px-3.5 flex items-center justify-between gap-2 lg:gap-3 z-30">
        {/* Left: Unified Hoàng Hải · RoadGuard Logo */}
        <div className="flex items-center gap-2 shrink-0">
          <a
            href="/"
            onClick={linkHandler('/')}
            className="flex items-center rounded-lg px-1 py-0.5 hover:bg-[var(--hover-bg)] transition-colors"
            title="Hoàng Hải · CAD & GIS Studio — Về trang giới thiệu"
          >
            <BrandLogo size="sm" subtitle="CAD & GIS Studio" />
          </a>
        </div>

        {/* Center: Primary Workspace View Tabs */}
        <nav
          aria-label="Chế độ hiển thị không gian làm việc"
          className="flex items-center p-1 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-xl shrink-0 gap-1"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id
            const Icon = tab.icon
            const tabTooltips = {
              map: 'Chế độ xem Bản đồ GIS (2D/3D trên nền ảnh vệ tinh & bản đồ số)',
              cad: 'Chế độ xem Bản vẽ kỹ thuật CAD 2D (.DXF)',
              json: 'Chế độ xem & kiểm tra dữ liệu không gian GeoJSON (Chuẩn RFC 7946)',
            }
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                title={tabTooltips[tab.id] || tab.label}
                aria-label={tabTooltips[tab.id] || tab.label}
                className={`flex items-center gap-1.5 px-2.5 lg:px-3 xl:px-3.5 py-1.5 rounded-lg text-[12px] lg:text-[12.5px] font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? '[background:var(--cta-bg)] text-[var(--cta-fg)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]'
                }`}
              >
                <Icon
                  size={14}
                  className={`shrink-0 ${active ? 'text-[var(--cta-fg)]' : 'text-[var(--accent-ink)]'}`}
                />
                <span className="hidden lg:inline">{tab.label}</span>
              </button>
            )
          })}
        </nav>

        {/* Right: Basemap Selector + Quick Export + Theme Toggle + Right Inspector Toggle */}
        <div className="flex items-center gap-1.5 xl:gap-2 shrink-0">
          {/* Basemap Switcher */}
          <div className="hidden sm:flex items-center p-0.5 bg-[var(--surface-subtle)] border border-[var(--border)] rounded-lg text-[12px] font-semibold">
            <button
              type="button"
              onClick={() => setMapStyle('satellite')}
              title="Chuyển sang nền ảnh vệ tinh (Esri World Imagery)"
              aria-label="Chuyển sang nền ảnh vệ tinh (Esri World Imagery)"
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                mapStyle === 'satellite'
                  ? 'bg-[var(--surface-raised)] text-[var(--accent-ink)] shadow-2xs border border-[var(--border)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] border border-transparent'
              }`}
            >
              <Satellite size={13.5} className="shrink-0" />
              <span className="hidden xl:inline">Vệ tinh</span>
            </button>
            <button
              type="button"
              onClick={() => setMapStyle('osm')}
              title="Chuyển sang nền bản đồ số đường phố (OpenStreetMap)"
              aria-label="Chuyển sang nền bản đồ số đường phố (OpenStreetMap)"
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                mapStyle === 'osm'
                  ? 'bg-[var(--surface-raised)] text-[var(--accent-ink)] shadow-2xs border border-[var(--border)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] border border-transparent'
              }`}
            >
              <Map size={13.5} className="shrink-0" />
              <span className="hidden xl:inline">Bản đồ số</span>
            </button>
          </div>

          {/* Stale CRS Indicator Pill in Header */}
          {isCrsStale && (
            <div
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border rg-badge-danger text-[11.5px] font-bold whitespace-nowrap shrink-0"
              title="Cấu hình CRS đã thay đổi so với dữ liệu đang xem. Vui lòng bấm Phân tích lại."
            >
              <AlertTriangle size={13} className="shrink-0" />
              <span>CRS chưa áp dụng</span>
            </div>
          )}

          {/* Quick Export Excel */}
          {isLive && (
            <button
              type="button"
              onClick={handleQuickExcel}
              disabled={isExcelExportBlocked}
              title={getExportBlockedReason('excel') || 'Xuất báo cáo khối lượng kỹ thuật ra file Excel (.XLSX - 3 Sheets)'}
              aria-label={getExportBlockedReason('excel') || 'Xuất báo cáo khối lượng kỹ thuật ra file Excel (.XLSX - 3 Sheets)'}
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 xl:px-3 h-8 rounded-lg text-[12px] font-bold transition-colors border whitespace-nowrap shrink-0 ${
                isExcelExportBlocked
                  ? isCrsStale
                    ? 'rg-badge-danger cursor-not-allowed opacity-75'
                    : 'rg-badge-warning cursor-not-allowed opacity-75'
                  : 'rg-badge-success hover:opacity-90 cursor-pointer'
              }`}
            >
              <FileSpreadsheet size={14} className="shrink-0" />
              <span className="hidden lg:inline">
                {isCrsStale ? 'CRS đổi' : isSurfaceAreaProvisional ? 'Cần dựng lại B' : 'Xuất Excel'}
              </span>
            </button>
          )}

          {/* Light / Dark Theme Toggle */}
          <ThemeToggleButton compact />

          {/* Right Inspector Toggle */}
          <button
            type="button"
            onClick={() => setInspectorCollapsed((v) => !v)}
            title={
              inspectorCollapsed
                ? 'Mở bảng Thông số & Lớp bản đồ (Bên phải)'
                : 'Thu gọn bảng Thông số & Lớp bản đồ (Bên phải)'
            }
            aria-label={
              inspectorCollapsed
                ? 'Mở bảng Thông số & Lớp bản đồ (Bên phải)'
                : 'Thu gọn bảng Thông số & Lớp bản đồ (Bên phải)'
            }
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              !inspectorCollapsed
                ? 'bg-[var(--selected-bg)] border-[var(--selected-border)] text-[var(--accent-ink)]'
                : 'bg-[var(--surface-raised)] border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:border-[var(--border-strong)]'
            }`}
          >
            {inspectorCollapsed ? (
              <PanelRightOpen size={14} className="text-[var(--accent-ink)] shrink-0" />
            ) : (
              <PanelRightClose size={14} className="text-[var(--accent-ink)] shrink-0" />
            )}
            <span className="hidden xl:inline">Thông số</span>
            {isSurfaceAreaProvisional && (
              <span className="w-2 h-2 rounded-full bg-[var(--warning)] shrink-0" />
            )}
          </button>
        </div>
      </header>

      {/* ── 2. Studio 3-Column Workstation Body ── */}
      <div className="flex-1 flex overflow-hidden relative min-h-0">
        {/* Column 1: Left Input & Configuration Panel */}
        <Sidebar
          cadFile={rawDxfFile}
          onDataLoaded={handleDataLoaded}
          onAnalyticsLoaded={setAnalyticsData}
          onOverlayLoaded={setRoadOverlay}
          onCadFileChange={handleCadFileChange}
          geoJsonData={geoJsonData}
          analyticsData={analyticsData}
          completedSegments={completedSegments}
          setCompletedSegments={setCompletedSegments}
          roadParams={roadParams}
          setRoadParams={setRoadParams}
          collapsed={sidebarCollapsed}
          setCollapsed={setSidebarCollapsed}
          onCustomFeaturesChange={setCustomCadFeatures}
          onInspectorBridgeChange={setInspectorBridge}
          onSwitchTab={setActiveTab}
          onCrsStaleChange={setIsCrsStale}
          onCrsLifecycleChange={setCrsLifecycleState}
          onAppliedCrsConfigChange={setAppliedCrsConfig}
        />

        {/* Column 2: Center Primary Viewport */}
        <main className="flex-1 flex flex-col relative overflow-hidden bg-[var(--background)] min-w-0">
          <div className="flex-1 relative overflow-hidden">
            {/* Left Workspace Edge Expand Button (when Left Sidebar is closed) */}
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                className={`absolute left-0 ${
                  activeTab === 'map' ? 'top-3' : 'top-16'
                } z-20 flex items-center gap-2 pl-2.5 pr-3 py-2 rounded-r-xl bg-[color-mix(in_oklab,var(--surface-raised)_85%,transparent)] backdrop-blur-md hover:bg-[var(--surface-raised)] border border-l-0 border-[var(--border)] hover:border-[var(--border-strong)] text-[12px] font-bold text-[var(--foreground)] shadow-md transition-colors cursor-pointer whitespace-nowrap`}
                title="Mở bảng Cấu hình dữ liệu & tuyến (Bên trái)"
                aria-label="Mở bảng Cấu hình dữ liệu & tuyến (Bên trái)"
              >
                <PanelLeftOpen size={14} className="text-[var(--accent-ink)] shrink-0" />
                <span>Mở Cấu Hình</span>
              </button>
            )}

            {/* Right Workspace Edge Expand Button (when Right Sidebar is closed) */}
            {inspectorCollapsed && (
              <button
                type="button"
                onClick={() => setInspectorCollapsed(false)}
                className="absolute bottom-10 right-0 z-20 flex items-center gap-2 pl-3 pr-2.5 py-2 rounded-l-xl bg-[color-mix(in_oklab,var(--surface-raised)_85%,transparent)] backdrop-blur-md hover:bg-[var(--surface-raised)] border border-r-0 border-[var(--border)] hover:border-[var(--border-strong)] text-[12px] font-bold text-[var(--foreground)] shadow-md transition-colors cursor-pointer whitespace-nowrap"
                title="Mở bảng Thông số & Lớp bản đồ (Bên phải)"
                aria-label="Mở bảng Thông số & Lớp bản đồ (Bên phải)"
              >
                <PanelRightOpen size={14} className="text-[var(--accent-ink)] shrink-0" />
                <span>Mở Thông Số &amp; Lớp</span>
              </button>
            )}

            {/* Tab 1: GIS Map View */}
            <div
              className="w-full h-full"
              style={{ display: activeTab === 'map' ? 'block' : 'none' }}
            >
              <CadMap
                geoJsonData={geoJsonData}
                customCadFeatures={customCadFeatures}
                roadOverlay={roadOverlay}
                mapStyle={mapStyle}
                showGeometry={showGeometry}
                showVertices={showVertices}
                showCenterline={showCenterline}
                showRoadSurface={showRoadSurface}
                showEdges={showEdges}
                showStations={showStations}
                showSlabs={showSlabs}
                showSlabLabels={showSlabLabels}
                completedSegments={completedSegments}
                focusedSegment={focusedSegment}
                roadParams={roadParams}
                crsConfig={{
                  centralMeridian: inspectorBridge.centralMeridian,
                  scaleFactor: inspectorBridge.scaleFactor,
                  axisOrder: inspectorBridge.axisOrder,
                  crsConfigured: inspectorBridge.crsConfigured,
                }}
                coordDisplayMode={coordDisplayMode}
                onCoordDisplayModeChange={setCoordDisplayMode}
                isVisible={activeTab === 'map'}
              />
            </div>

            {/* Tab 2: 2D CAD Canvas Viewport */}
            <div
              className="w-full h-full"
              style={{ display: activeTab === 'cad' ? 'block' : 'none' }}
            >
              <CadViewer
                rawDxfFile={rawDxfFile}
                onFileLoaded={setRawDxfFile}
                onStatsLoaded={setCadStats}
                isVisible={activeTab === 'cad'}
              />
            </div>

            {/* Tab 3: GeoJSON Inspector (RFC 7946) */}
            {activeTab === 'json' && (
              <div className="w-full h-full flex flex-col bg-[var(--background)] overflow-hidden select-text">
                {/* GeoJSON Inspector Header & RFC 7946 Telemetry */}
                <div className="shrink-0 bg-[var(--surface-raised)] border-b border-[var(--border)] px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 select-none">
                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="w-9 h-9 rounded-xl bg-[var(--accent-subtle)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-ink)] shrink-0">
                      <Database size={16} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13.5px] font-bold text-[var(--foreground)] uppercase tracking-wide">
                          Cấu Trúc Không Gian GeoJSON (Chuẩn RFC 7946)
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border rg-badge-success whitespace-nowrap shrink-0">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          <span>WGS-84 [Lon, Lat]</span>
                        </span>
                      </div>
                      {exportGeoJson && (
                        <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-[11.5px] text-[var(--text-secondary)] font-mono tabular-nums mt-0.5">
                          <span>Đối tượng: <strong className="text-[var(--foreground)]">{exportGeoJson.features?.length || 0}</strong></span>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1">
                            Bbox:
                            <span className="px-1.5 py-0.5 rounded bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--accent-ink)] text-[10.5px]">
                              {Array.isArray(exportGeoJson.bbox)
                                ? `[${exportGeoJson.bbox.map((v) => Number(v).toFixed(5)).join(', ')}]`
                                : 'Chưa có'}
                            </span>
                          </span>
                          <span>•</span>
                          <span>{(JSON.stringify(exportGeoJson).length / 1024).toFixed(1)} KB</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {exportGeoJson && (
                    <div className="flex items-center flex-wrap gap-2">
                      {isSurfaceAreaProvisional && inspectorBridge.onRecomputeWidth && (
                        <button
                          type="button"
                          onClick={inspectorBridge.onRecomputeWidth}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-bold border rg-badge-warning cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw size={13} className="shrink-0" />
                          <span>Dựng lại theo B = {normalizedParams.roadWidth}m</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleCopyGeoJson}
                        disabled={isGeoJsonExportBlocked}
                        title={getExportBlockedReason('geojson') || 'Sao Chép Toàn Bộ GeoJSON (RFC 7946)'}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-bold transition-all border whitespace-nowrap ${
                          isGeoJsonExportBlocked
                            ? 'bg-[var(--disabled-bg)] text-[var(--disabled-fg)] border-[var(--border)] cursor-not-allowed'
                            : 'bg-[var(--surface-subtle)] hover:bg-[var(--hover-bg)] text-[var(--foreground)] border-[var(--border)] hover:border-[var(--border-strong)] cursor-pointer'
                        }`}
                      >
                        {copied ? <Check size={14} className="text-[var(--success)] shrink-0" /> : <Copy size={14} className="text-[var(--accent-ink)] shrink-0" />}
                        <span>{copied ? 'Đã Sao Chép!' : 'Sao Chép GeoJSON'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadGeoJsonFile}
                        disabled={isGeoJsonExportBlocked}
                        title={getExportBlockedReason('geojson') || 'Tải Tệp GeoJSON (RFC 7946)'}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-bold transition-all border whitespace-nowrap ${
                          isGeoJsonExportBlocked
                            ? 'bg-[var(--disabled-bg)] text-[var(--disabled-fg)] border-[var(--border)] cursor-not-allowed'
                            : 'bg-[var(--surface-subtle)] hover:bg-[var(--hover-bg)] border-[var(--border)] hover:border-[var(--border-strong)] text-[var(--foreground)] cursor-pointer'
                        }`}
                      >
                        <Download size={14} className="text-[var(--accent-ink)] shrink-0" />
                        <span>Tải Tệp .geojson</span>
                      </button>

                      <button
                        type="button"
                        data-testid="open-roadguard-draft-modal-btn"
                        onClick={() => setShowRoadGuardDraftModal(true)}
                        disabled={isDraftExportBlocked}
                        title={getExportBlockedReason('draft') || 'Xuất RoadGuard Draft (.json)'}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-bold transition-all border whitespace-nowrap ${
                          isDraftExportBlocked
                            ? 'bg-[var(--disabled-bg)] text-[var(--disabled-fg)] border-[var(--border)] cursor-not-allowed'
                            : '[background:var(--cta-bg)] hover:[background:var(--cta-hover-bg)] border-[var(--accent-border)] text-[var(--cta-fg)] cursor-pointer shadow-xs'
                        }`}
                      >
                        <Compass size={14} className="shrink-0" />
                        <span>Xuất RoadGuard Draft (.json)</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* GeoJSON Content Area */}
                <div className="flex-1 p-6 overflow-auto font-mono text-[12.5px] select-text">
                  {exportGeoJson ? (
                    <div className="max-w-5xl mx-auto space-y-3">
                      {isSurfaceAreaProvisional && (
                        <div className="rg-alert rg-alert-warn font-sans">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            Bề rộng mặt đường đã thay đổi ({analyzedRoadWidth}m →{' '}
                            {normalizedParams.roadWidth}m). Hãy phân tích lại để cập nhật đa giác RoadSurface chính thức trước khi xuất file.
                          </span>
                        </div>
                      )}
                      <pre className="p-5 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] shadow-[var(--shadow-resting)] overflow-x-auto whitespace-pre font-mono text-[12px] text-[var(--foreground)] select-text cursor-text leading-relaxed">
                        {formattedJsonPreview}
                      </pre>
                      {!showFullJson &&
                        JSON.stringify(exportGeoJson, null, 2).length > 45000 && (
                          <div className="text-center pt-2 font-sans">
                            <button
                              type="button"
                              onClick={() => setShowFullJson(true)}
                              className="rg-btn px-4 py-2 text-[12.5px]"
                            >
                              Hiển thị toàn bộ JSON đầy đủ
                            </button>
                          </div>
                        )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full text-[var(--text-secondary)] gap-3 select-none font-sans">
                      <div className="w-14 h-14 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] flex items-center justify-center text-[var(--accent-ink)] shadow-xs">
                        <Database size={26} />
                      </div>
                      <p className="text-[15px] font-bold text-[var(--foreground)]">
                        Chưa có dữ liệu GeoJSON (RFC 7946)
                      </p>
                      <p className="text-[13px] text-[var(--text-muted)] text-center max-w-md">
                        Nạp bản vẽ CAD hoặc tọa độ VN-2000 và bấm Phân Tích &amp; Dựng Tuyến để kiểm tra cấu trúc không gian.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Column 3: Right Inspector & Export Panel */}
        {!inspectorCollapsed && (
          <RightInspectorPanel
            geoJsonData={geoJsonData}
            analyticsData={analyticsData}
            roadParams={roadParams}
            layerVisibility={layerVisibility}
            onToggleLayer={handleToggleGisLayer}
            completedSegments={completedSegments}
            onToggleSegment={handleToggleSegment}
            onSelectAllSegments={(ids) => setCompletedSegments(ids)}
            onClearAllSegments={() => setCompletedSegments([])}
            onFocusSegment={handleFocusSegmentById}
            cadLayerStats={inspectorBridge.cadLayerStats}
            cadLayerVisibility={inspectorBridge.cadLayerVisibility}
            loadingLayers={inspectorBridge.loadingLayers}
            onToggleCadLayer={inspectorBridge.onToggleCadLayer}
            onToggleAllCadLayers={inspectorBridge.onToggleAllCadLayers}
            selectedCadLayer={inspectorBridge.selectedCadLayer}
            onSelectCadLayerForParse={inspectorBridge.onSelectCadLayerForParse}
            centralMeridian={inspectorBridge.centralMeridian}
            scaleFactor={inspectorBridge.scaleFactor}
            axisOrder={inspectorBridge.axisOrder}
            sourceDataKind={inspectorBridge.sourceDataKind}
            crsConfigured={inspectorBridge.crsConfigured}
            crsLifecycleState={crsLifecycleState}
            isCrsStale={isCrsStale}
            coordDisplayMode={coordDisplayMode}
            onCoordDisplayModeChange={setCoordDisplayMode}
            onOpenRoadGuardDraftModal={() => setShowRoadGuardDraftModal(true)}
            onRecomputeWidth={inspectorBridge.onRecomputeWidth}
            isLoading={inspectorBridge.isLoading}
            onCollapse={() => setInspectorCollapsed(true)}
          />
        )}
      </div>

      {/* ── 3. Bottom Engineering Telemetry Status Strip (Compact & Clean) ── */}
      <footer className="h-[30px] shrink-0 bg-[var(--surface-raised)] border-t border-[var(--border)] px-4 flex items-center justify-between text-[11.5px] font-mono text-[var(--text-secondary)] select-none z-30">
        <div className="flex items-center gap-2.5 min-w-0 overflow-hidden">
          <span className="flex items-center gap-1.5 shrink-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                inspectorBridge.sourceDataKind === 'wgs84' ? 'bg-[var(--info)]' : 'bg-[var(--success)]'
              }`}
            />
            {inspectorBridge.sourceDataKind === 'wgs84' ? (
              <span>
                <strong className="text-[var(--info)]">WGS-84</strong>
                {inspectorBridge.crsConfigured && inspectorBridge.centralMeridian && (
                  <span className="text-[var(--text-muted)] ml-1.5">
                    · VN-2000 (L₀={inspectorBridge.centralMeridian}°)
                  </span>
                )}
              </span>
            ) : (
              <span>
                <strong className="text-[var(--foreground)]">
                  {inspectorBridge.sourceDataKind === 'coords' ? 'VN-2000' : 'CAD (.DXF)'}
                </strong>
                {inspectorBridge.crsConfigured && inspectorBridge.centralMeridian && (
                  <span className="text-[var(--text-muted)] ml-1.5">
                    L₀={inspectorBridge.centralMeridian}° · k₀={inspectorBridge.scaleFactor}
                  </span>
                )}
              </span>
            )}
          </span>
          {vertexCount > 0 && (
            <>
              <span className="hidden lg:inline text-[var(--border)]">|</span>
              <span className="hidden lg:inline tabular-nums shrink-0">
                <strong className="text-[var(--accent-ink)]">{vertexCount}</strong> đỉnh
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {isLive && (
            <>
              <span className="tabular-nums">
                L = <strong className="text-[var(--foreground)]">{totalLengthVal.toFixed(2)}m</strong>
              </span>
              <span className="text-[var(--border)]">|</span>
              <span className="tabular-nums">
                B = <strong className="text-[var(--accent-ink)]">{normalizedParams.roadWidth != null ? `${normalizedParams.roadWidth.toFixed(2)}m` : NO_DATA}</strong>
              </span>
              <span className="hidden sm:inline text-[var(--border)]">|</span>
              <span className="hidden sm:inline tabular-nums">
                S ={' '}
                <strong className={isSurfaceAreaProvisional ? 'text-[var(--warning)]' : 'text-[var(--success)]'}>
                  {fmtArea(surfaceAreaVal ?? nominalAreaVal)}
                  {surfaceAreaVal != null && isSurfaceAreaProvisional ? ' (Tạm tính)' : ''}
                </strong>
              </span>
            </>
          )}
        </div>
      </footer>

      {/* ── RoadGuard Geometry Draft Export Modal ── */}
      <RoadGuardDraftExportModal
        isOpen={showRoadGuardDraftModal}
        onClose={() => setShowRoadGuardDraftModal(false)}
        geoJsonData={exportGeoJson}
        drawingLoadId={drawingLoadId}
        roadParams={normalizedParams}
        isSurfaceAreaProvisional={isSurfaceAreaProvisional}
        analyzedRoadWidth={analyzedRoadWidth}
        isCrsStale={isCrsStale}
        crsLifecycleState={crsLifecycleState}
      />

      {/* ── Toast Notifications ── */}
      <Toaster
        position="top-center"
        toastOptions={{
          duration: 3500,
          style: {
            background: 'var(--surface-raised)',
            color: 'var(--foreground)',
            fontFamily: 'var(--font-body)',
            fontSize: '13px',
            border: '1px solid var(--border-strong)',
            borderRadius: '12px',
            boxShadow: 'var(--shadow-floating)',
          },
        }}
      />
    </div>
  )
}
