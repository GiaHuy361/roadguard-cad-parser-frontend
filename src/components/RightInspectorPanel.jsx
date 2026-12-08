import { useState, useMemo } from 'react'
import {
  BarChart3,
  Layers,
  Navigation,
  FileSpreadsheet,
  Download,
  Eye,
  EyeOff,
  Search,
  CheckSquare,
  Square,
  AlertTriangle,
  RefreshCw,
  Compass,
  Ruler,
  Grid,
  MapPin,
  ChevronRight,
  ShieldCheck,
  Lock,
  Sparkles,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { downloadExcelReport } from '../utils/excelExporter'
import {
  enrichGeoJsonWithEngineeringFeatures,
  normalizeRoadParams,
} from '../utils/roadEngineeringBuilder'
import {
  wgs84ToVn2000,
  vn2000ToWgs84,
} from '../utils/crsTransformEngine'

const LAYER_CATEGORIES = {
  ALL: { label: 'Tất cả' },
  CENTER: { label: 'Tim tuyến', keywords: ['tim', 'center', 'truc', 'tuyen'] },
  EDGE: { label: 'Mép đường', keywords: ['mep', 'nhua', 'betong', 'lề', 'le', 'via', 'curb', 'road', 'duong'] },
  DRAIN: { label: 'Thoát nước', keywords: ['cong', 'ranh', 'thoat', 'nuoc', 'drain', 'culvert', 'ho ga'] },
  BUILD: { label: 'Công trình', keywords: ['nha', 'tuong', 'cong trinh', 'building', 'house', 'khu'] },
  OTHER: { label: 'Khác', keywords: [] },
}

function categorizeLayer(layerName) {
  const lower = (layerName || '').toLowerCase()
  for (const [key, cat] of Object.entries(LAYER_CATEGORIES)) {
    if (key === 'ALL' || key === 'OTHER') continue
    if (cat.keywords.some((k) => lower.includes(k))) return key
  }
  return 'OTHER'
}

export default function RightInspectorPanel({
  geoJsonData,
  analyticsData,
  roadParams,
  layerVisibility = {
    surface: true,
    slabs: true,
    slabLabels: false,
    centerline: true,
    edges: true,
    stations: true,
    vertices: false,
  },
  onToggleLayer,
  completedSegments = [],
  onToggleSegment,
  onSelectAllSegments,
  onClearAllSegments,
  onFocusSegment,
  cadLayerStats = [],
  cadLayerVisibility = {},
  loadingLayers = {},
  onToggleCadLayer,
  onToggleAllCadLayers,
  selectedCadLayer = '',
  onSelectCadLayerForParse,
  centralMeridian = '',
  scaleFactor = '0.9999',
  axisOrder = 'AUTO',
  sourceDataKind = 'cad',
  crsConfigured = true,
  crsLifecycleState = 'VALID_APPLIED',
  isCrsStale = false,
  coordDisplayMode = 'DUAL',
  onCoordDisplayModeChange = null,
  onOpenRoadGuardDraftModal = null,
  onRecomputeWidth,
  isLoading = false,
  onCollapse,
}) {
  const [convDirection, setConvDirection] = useState('WGS84_TO_VN2000')
  const [convLon, setConvLon] = useState('106.68755894')
  const [convLat, setConvLat] = useState('10.77249051')
  const [convXNorth, setConvXNorth] = useState('1191450.25')
  const [convYEast, setConvYEast] = useState('602340.125')
  const [scheduleType, setScheduleType] = useState('stations') // 'stations' | 'vertices'
  const [activeSubTab, setActiveSubTab] = useState('metrics')
  const [layerSearch, setLayerSearch] = useState('')
  const [layerCategory, setLayerCategory] = useState('ALL')

  const normalizedParams = useMemo(() => normalizeRoadParams(roadParams), [roadParams])



  const enrichedBundle = useMemo(() => {
    if (!geoJsonData) return null
    return enrichGeoJsonWithEngineeringFeatures(geoJsonData, normalizedParams, [], completedSegments)
  }, [geoJsonData, normalizedParams, completedSegments])

  const effectiveGeoJson = enrichedBundle?.geoJson || geoJsonData
  const stats = enrichedBundle?.analytics || analyticsData || effectiveGeoJson?.analytics || {}
  const dynamicSegments = enrichedBundle?.droneSegments || []

  const hasGeometry = Boolean(
    effectiveGeoJson?.features?.length > 0 || Number(stats.totalLengthMeters) > 0
  )

  const isWgs84Source =
    sourceDataKind === 'wgs84' || effectiveGeoJson?.sourceDataKind === 'WGS84_IMPORT'
  const isCoordsSource =
    sourceDataKind === 'coords' || effectiveGeoJson?.sourceDataKind === 'VN2000_COORDS'
  const isSurfaceAreaProvisional = Boolean(stats.isSurfaceAreaProvisional)
  const analyzedRoadWidth =
    stats.analyzedRoadWidth != null && Number(stats.analyzedRoadWidth) > 0
      ? Number(stats.analyzedRoadWidth)
      : normalizedParams.roadWidth

  const getExportBlockedReason = (targetFormat = 'all') => {
    if (crsLifecycleState === 'ANALYZING') {
      return 'Hệ thống đang phân tích dữ liệu hình học. Vui lòng chờ quá trình hoàn tất trước khi xuất.'
    }
    if (isSurfaceAreaProvisional) {
      return `Bề rộng mặt đường đã đổi từ ${analyzedRoadWidth}m sang ${normalizedParams.roadWidth}m. Hãy bấm Cập Nhật & Dựng Lại Mặt Đường trước khi xuất dữ liệu chính thức.`
    }
    if (normalizedParams.pavementDesign && !normalizedParams.pavementDesign.valid) {
      return normalizedParams.pavementDesign.errors[0]
    }
    // If source data is native WGS-84, GeoJSON export does not require VN-2000 CRS
    if (isWgs84Source && targetFormat === 'geojson') {
      return null
    }
    if (crsLifecycleState === 'UNCONFIGURED') {
      return 'Hệ quy chiếu VN-2000 chưa được cấu hình. Vui lòng chọn L₀ trước khi xuất dữ liệu.'
    }
    if (crsLifecycleState === 'INVALID_CONFIG') {
      return 'Tham số CRS không hợp lệ (L₀ phải từ 100° đến 112°).'
    }
    if (isCrsStale) {
      return 'Cấu hình CRS đã thay đổi (STALE). Hãy bấm Phân Tích Lại trước khi xuất.'
    }
    return null
  }

  const isGeoJsonExportBlocked = Boolean(getExportBlockedReason('geojson'))
  const isExcelExportBlocked = Boolean(getExportBlockedReason('excel'))
  const isExportBlocked = isExcelExportBlocked

  const isSyntheticSample = useMemo(() => {
    if (!effectiveGeoJson) return false
    if (effectiveGeoJson.isSyntheticSample || effectiveGeoJson.properties?.isSyntheticSample) return true
    if (effectiveGeoJson.features) {
      return effectiveGeoJson.features.some(
        (f) =>
          f.properties?.isSyntheticSample ||
          f.properties?.roadCode === 'GEO-GJ-20261025-01' ||
          String(f.properties?.warning || '').includes('MINH HỌA')
      )
    }
    return false
  }, [effectiveGeoJson])

  const activeLayerStats = useMemo(() => {
    const rawList =
      (Array.isArray(cadLayerStats) && cadLayerStats.length > 0 && cadLayerStats) ||
      (Array.isArray(effectiveGeoJson?.layerStats) && effectiveGeoJson.layerStats.length > 0 && effectiveGeoJson.layerStats) ||
      (Array.isArray(analyticsData?.layerBreakdown) && analyticsData.layerBreakdown) ||
      null

    if (rawList) {
      return rawList
        .map((item) => {
          const name = item.name || item.layer || 'UNKNOWN'
          const count = Number(item.count ?? item.entityCount ?? 0)
          return {
            name,
            count,
            category: categorizeLayer(name),
          }
        })
        .sort((a, b) => b.count - a.count)
    }

    const rawObj =
      effectiveGeoJson?.layerStats ||
      analyticsData?.layerStats ||
      geoJsonData?.layerStats ||
      null

    if (rawObj && typeof rawObj === 'object' && !Array.isArray(rawObj)) {
      return Object.entries(rawObj)
        .map(([name, count]) => ({
          name,
          count: Number(count) || 0,
          category: categorizeLayer(name),
        }))
        .sort((a, b) => b.count - a.count)
    }

    return []
  }, [cadLayerStats, effectiveGeoJson, analyticsData, geoJsonData])

  const filteredCadLayers = useMemo(() => {
    return activeLayerStats.filter((item) => {
      const matchSearch =
        !layerSearch.trim() ||
        item.name.toLowerCase().includes(layerSearch.trim().toLowerCase())
      const matchCat = layerCategory === 'ALL' || item.category === layerCategory
      return matchSearch && matchCat
    })
  }, [activeLayerStats, layerSearch, layerCategory])

  const handleExportGeoJson = () => {
    if (!effectiveGeoJson) {
      toast.error('Chưa có dữ liệu GeoJSON để tải xuống.')
      return
    }
    const blockedReason = getExportBlockedReason('geojson')
    if (blockedReason) {
      toast.error(blockedReason, { duration: 5000 })
      return
    }
    try {
      const exportPayload = {
        type: 'FeatureCollection',
        bbox: effectiveGeoJson.bbox || null,
        crsMetadata: effectiveGeoJson.crsMetadata || {
          sourceCrs: 'VN-2000',
          targetCrs: 'EPSG:4326 (WGS-84)',
          centralMeridian: Number.isFinite(Number(centralMeridian)) && Number(centralMeridian) >= 100 && Number(centralMeridian) <= 112 ? Number(centralMeridian) : null,
          scaleFactor: Number.isFinite(Number(scaleFactor)) && Number(scaleFactor) >= 0.9 && Number(scaleFactor) <= 1.1 ? Number(scaleFactor) : null,
          axisOrder,
        },
        engineeringMetrics: stats,
        features: effectiveGeoJson.features || [],
      }
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: 'application/geo+json;charset=utf-8',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'CAD_GIS_Studio_Corridor_RFC7946.geojson'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      toast.success('Đã xuất file GeoJSON chuẩn RFC 7946 thành công!')
    } catch (err) {
      toast.error('Lỗi khi xuất GeoJSON: ' + err.message)
    }
  }

  const handleExportExcel = () => {
    const blockedReason = getExportBlockedReason('excel')
    if (blockedReason) {
      toast.error(blockedReason, { duration: 5000 })
      return
    }
    downloadExcelReport({
      geoJsonData: effectiveGeoJson,
      analyticsData: stats,
      roadParams: normalizedParams,
    })
  }

  const validScaleFactor = useMemo(() => {
    const raw = Number(scaleFactor)
    return Number.isFinite(raw) && raw >= 0.9000 && raw <= 1.1000 ? raw : null
  }, [scaleFactor])

  const isVn2000Ready =
    crsConfigured !== false &&
    Boolean(centralMeridian) &&
    Number.isFinite(Number(centralMeridian)) &&
    Number(centralMeridian) >= 100 &&
    Number(centralMeridian) <= 112 &&
    validScaleFactor !== null

  const liveConversionResult = useMemo(() => {
    if (!isVn2000Ready || validScaleFactor === null) {
      return {
        valid: false,
        error:
          'Chưa cấu hình hệ quy chiếu VN-2000 hợp lệ (cần L₀ 100-112° và múi chiếu k₀ hợp lệ).',
      }
    }
    const cfg = {
      centralMeridian: Number(centralMeridian),
      scaleFactor: validScaleFactor,
    }
    if (convDirection === 'WGS84_TO_VN2000') {
      return wgs84ToVn2000(Number(convLon), Number(convLat), cfg)
    }
    return vn2000ToWgs84(Number(convYEast), Number(convXNorth), cfg)
  }, [
    isVn2000Ready,
    centralMeridian,
    scaleFactor,
    convDirection,
    convLon,
    convLat,
    convXNorth,
    convYEast,
  ])

  const coordinateScheduleRows = useMemo(() => {
    if (!effectiveGeoJson?.features) return []
    const cfg = isVn2000Ready && validScaleFactor !== null
      ? {
          centralMeridian: Number(centralMeridian),
          scaleFactor: validScaleFactor,
        }
      : null

    if (scheduleType === 'stations') {
      const stations = effectiveGeoJson.features.filter(
        (f) =>
          f.geometry?.type === 'Point' &&
          f.properties?.type === 'StationMilestone'
      )
      return stations.map((st, idx) => {
        const [lon, lat] = st.geometry.coordinates
        const vn = cfg ? wgs84ToVn2000(lon, lat, cfg) : { valid: false }
        return {
          code: st.properties?.name || `Km0+${idx * 100}`,
          distMeters: st.properties?.distMeters ?? idx * 100,
          lon: Number(lon),
          lat: Number(lat),
          vn2000: vn.valid ? vn : null,
        }
      })
    }

    const cl =
      effectiveGeoJson.features.find(
        (f) =>
          f.geometry?.type === 'LineString' &&
          (f.properties?.type === 'Centerline' ||
            f.properties?.layer === 'TIM_TUYEN_CHINH')
      ) ||
      effectiveGeoJson.features.find((f) => f.geometry?.type === 'LineString')
    const coords = cl?.geometry?.coordinates || []
    return coords.slice(0, 200).map((c, idx) => {
      const lon = Number(c[0])
      const lat = Number(c[1])
      const vn = cfg ? wgs84ToVn2000(lon, lat, cfg) : { valid: false }
      return {
        code: `V-${String(idx + 1).padStart(3, '0')}`,
        distMeters: null,
        lon,
        lat,
        vn2000: vn.valid ? vn : null,
      }
    })
  }, [
    effectiveGeoJson,
    scheduleType,
    isVn2000Ready,
    centralMeridian,
    scaleFactor,
  ])

  const totalLen = Number(stats.totalLengthMeters || 0)
  const roadWidthVal =
    normalizedParams.roadWidth != null && normalizedParams.roadWidth > 0
      ? normalizedParams.roadWidth
      : stats.roadWidth != null && Number(stats.roadWidth) > 0
      ? Number(stats.roadWidth)
      : null
  const nominalArea =
    stats.nominalAreaSqm != null && Number.isFinite(Number(stats.nominalAreaSqm))
      ? Number(stats.nominalAreaSqm)
      : totalLen > 0 && roadWidthVal != null
      ? Number((totalLen * roadWidthVal).toFixed(2))
      : null
  const surfaceArea =
    stats.surfaceAreaSqm != null && Number.isFinite(Number(stats.surfaceAreaSqm))
      ? Number(stats.surfaceAreaSqm)
      : null
  const totalSlabs =
    stats.estimatedConcreteSlabs != null && Number.isFinite(Number(stats.estimatedConcreteSlabs))
      ? Number(stats.estimatedConcreteSlabs)
      : null
  const longitudinalSlabs =
    stats.longitudinalSlabs != null && Number.isFinite(Number(stats.longitudinalSlabs))
      ? Number(stats.longitudinalSlabs)
      : null
  const stationCount =
    stats.stationCount != null && Number.isFinite(Number(stats.stationCount))
      ? Number(stats.stationCount)
      : null
  const roadSegCount =
    stats.roadSegments != null && Number.isFinite(Number(stats.roadSegments))
      ? Number(stats.roadSegments)
      : dynamicSegments.length > 0
      ? dynamicSegments.length
      : null
  const completedCount = completedSegments.length
  const progressPct =
    dynamicSegments.length > 0
      ? Math.round((completedCount / dynamicSegments.length) * 100)
      : 0

  return (
    <aside className="w-[336px] max-w-full h-full bg-[var(--surface-raised)] border-l border-[var(--border)] flex flex-col select-none text-[var(--foreground)] shrink-0">
      {/* ── Sticky Panel Header & Tab Bar ── */}
      <div className="shrink-0 border-b border-[var(--border)] bg-[var(--surface-subtle)]">
        <div className="h-[40px] px-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h2 className="text-[11.5px] font-extrabold tracking-wider uppercase text-[var(--foreground)]">
            Thông số tuyến
          </h2>
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="Thu gọn bảng thông số"
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* ── Sub-navigation Tabs (Equal 4-column grid, RoadGuard CTA active pill) ── */}
        <div className="p-1.5 grid grid-cols-4 gap-1">
          <button
            type="button"
            onClick={() => setActiveSubTab('metrics')}
            title="Khối lượng & số liệu thiết kế kỹ thuật mặt đường"
            className={`min-w-0 flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'metrics'
                ? '[background:var(--cta-bg)] text-[var(--cta-fg)] shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]'
            }`}
          >
            <span className="truncate">Khối lượng</span>
            {isSurfaceAreaProvisional && (
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--warning)] shrink-0" title="Cần phân tích lại mặt đường" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('layers')}
            title="Quản lý và hiển thị các lớp CAD/GIS"
            className={`min-w-0 flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'layers'
                ? '[background:var(--cta-bg)] text-[var(--cta-fg)] shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]'
            }`}
          >
            <span className="truncate">Lớp CAD</span>
            {activeLayerStats.length > 0 && (
              <span
                className={`text-[9.5px] font-mono px-1 rounded-full tabular-nums font-bold shrink-0 ${
                  activeSubTab === 'layers'
                    ? 'bg-black/20 text-[var(--cta-fg)]'
                    : 'rg-badge-info border'
                }`}
              >
                {activeLayerStats.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('segments')}
            title="Phân đoạn khảo sát và theo dõi thi công"
            className={`min-w-0 flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'segments'
                ? '[background:var(--cta-bg)] text-[var(--cta-fg)] shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]'
            }`}
          >
            <span className="truncate">Phân đoạn</span>
            {dynamicSegments.length > 0 && (
              <span
                className={`text-[9.5px] font-mono px-1 rounded-full tabular-nums font-bold shrink-0 ${
                  activeSubTab === 'segments'
                    ? 'bg-black/20 text-[var(--cta-fg)]'
                    : 'rg-badge-success border'
                }`}
              >
                {dynamicSegments.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('coords')}
            title="Tra cứu & chuyển đổi tọa độ VN-2000 / WGS-84"
            className={`min-w-0 flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'coords'
                ? '[background:var(--cta-bg)] text-[var(--cta-fg)] shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]'
            }`}
          >
            <span className="truncate">Tọa độ</span>
          </button>
        </div>
      </div>

      {/* ── Single Unified Scrollable Body (NO nested double scrollbars) ── */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain [scrollbar-gutter:stable] p-4 space-y-4">
        {/* ════════════ TAB 1: METRICS & EXPORT ════════════ */}
        {activeSubTab === 'metrics' && (
          <>
            {!hasGeometry ? (
              <div className="my-2 p-5 rounded-xl bg-[var(--surface-subtle)] border border-dashed border-[var(--border)] text-center space-y-1.5">
                <Ruler className="w-5 h-5 text-[var(--accent-ink)] mx-auto" />
                <h3 className="text-[13px] font-bold text-[var(--foreground)]">
                  Chưa có dữ liệu tuyến
                </h3>
                <p className="text-[12px] text-[var(--text-muted)] leading-relaxed">
                  Nạp tệp <code className="font-mono">.dxf</code> hoặc nhập tọa độ bên trái rồi bấm{' '}
                  <span className="text-[var(--accent-ink)] font-semibold">Phân Tích &amp; Dựng Tuyến</span>.
                </p>
              </div>
            ) : (
              <>
                {/* Provisional Polygon Area Warning Banner */}
                {isSurfaceAreaProvisional && (
                  <div className="rg-alert rg-alert-warn flex-col space-y-2.5">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <h4 className="text-[12px] font-bold">
                          Bề rộng mặt đường đã thay đổi ({analyzedRoadWidth}m → {normalizedParams.roadWidth}m)
                        </h4>
                        <p className="text-[12px] text-[var(--foreground)] leading-relaxed">
                          Diện tích đa giác mặt đường hiện đang là <strong>tạm tính theo tỷ lệ</strong>. Không xuất hồ sơ chính thức khi chưa dựng lại đa giác từ máy chủ.
                        </p>
                      </div>
                    </div>
                    {onRecomputeWidth && (
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={onRecomputeWidth}
                        className="w-full py-2 px-3 rounded-lg [background:var(--cta-bg)] hover:[background:var(--cta-hover-bg)] text-[var(--cta-fg)] font-bold text-[12px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>Phân Tích Lại Theo B = {normalizedParams.roadWidth}m</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Synthetic Benchmark Sample Banner */}
                {isSyntheticSample && (
                  <div className="rg-alert rg-alert-warn flex-col space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-[12px]">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>DỮ LIỆU MINH HỌA – KHÔNG PHẢI TIM TUYẾN THỰC ĐỊA</span>
                    </div>
                    <div className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
                      Tuyến mẫu 3 điểm hình chữ L (204.03 m) chỉ phục vụ kiểm thử tính toán CRS, GeoJSON, dựng hình học và xuất JSON. Tọa độ minh họa không bám theo tim đường giao thông thực tế.
                    </div>
                  </div>
                )}

                {/* Primary KPI Cards */}
                <div className="space-y-2.5">
                  <div className="text-[11.5px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                    Chỉ số hình học &amp; Kết cấu
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
                      <div className="text-[11.5px] text-[var(--text-secondary)] font-semibold">
                        Chiều dài tim (L)
                      </div>
                      <div className="mt-1 text-[16.5px] font-extrabold font-mono tabular-nums text-[var(--foreground)]">
                        {totalLen.toLocaleString('vi-VN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        <span className="text-[12px] font-semibold text-[var(--accent-ink)]">m</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {isWgs84Source ? 'Trắc địa WGS-84 / UTM' : 'Hệ phẳng VN-2000'}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
                      <div className="text-[11.5px] text-[var(--text-secondary)] font-semibold">
                        Bề rộng mặt (B)
                      </div>
                      {roadWidthVal != null ? (
                        <>
                          <div className="mt-1 text-[16.5px] font-extrabold font-mono tabular-nums text-[var(--foreground)]">
                            {roadWidthVal.toFixed(2)}{' '}
                            <span className="text-[12px] font-semibold text-[var(--accent-ink)]">m</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                            {normalizedParams.laneCount != null && normalizedParams.slabWidth != null
                              ? `${normalizedParams.laneCount} dải × ${normalizedParams.slabWidth.toFixed(2)}m`
                              : 'Chưa có dữ liệu số dải'}
                          </div>
                        </>
                      ) : (
                        <>
                          <div
                            data-testid="metric-road-width-empty"
                            className="mt-1 text-[13px] font-mono italic text-[var(--text-muted)]"
                          >
                            Chưa có dữ liệu
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            Chưa xác nhận bề rộng B
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Area Comparison Card: Nominal LxB vs Planar Polygon */}
                  <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-2.5">
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                      <div>
                        <div className="text-[12px] text-[var(--text-secondary)] font-semibold">
                          Diện tích danh nghĩa (L × B)
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {nominalArea != null && roadWidthVal != null
                            ? `${totalLen.toFixed(2)}m × ${roadWidthVal.toFixed(2)}m`
                            : 'Cần chiều dài L và bề rộng B'}
                        </div>
                      </div>
                      {nominalArea != null ? (
                        <div
                          data-testid="metric-nominal-area-value"
                          className="text-[14.5px] font-extrabold font-mono tabular-nums text-[var(--foreground)] whitespace-nowrap"
                        >
                          {nominalArea.toLocaleString('vi-VN', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          <span className="text-[11.5px] font-normal text-[var(--text-muted)]">m²</span>
                        </div>
                      ) : (
                        <div
                          data-testid="metric-nominal-area-empty"
                          className="text-[12.5px] font-mono italic text-[var(--text-muted)]"
                        >
                          Chưa có dữ liệu
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div>
                        <div className="text-[12px] text-[var(--foreground)] font-bold">
                          Diện tích hình học (Polygon)
                        </div>
                        <div className="text-[11px] mt-0.5">
                          {surfaceArea == null ? (
                            <span className="text-[var(--text-muted)]">
                              Chưa có đa giác mặt đường
                            </span>
                          ) : isSurfaceAreaProvisional ? (
                            <span className="text-[var(--warning)] font-semibold">
                              Tạm tính (Chưa dựng lại B)
                            </span>
                          ) : (
                            <span className="text-[var(--success)] font-semibold">
                              Tính từ đa giác (Polygon)
                            </span>
                          )}
                        </div>
                      </div>
                      {surfaceArea != null ? (
                        <div
                          data-testid="metric-surface-area-value"
                          className={`text-[14.5px] font-extrabold font-mono tabular-nums whitespace-nowrap ${
                            isSurfaceAreaProvisional ? 'text-[var(--warning)]' : 'text-[var(--success)]'
                          }`}
                        >
                          {surfaceArea.toLocaleString('vi-VN', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          <span className="text-[11.5px] font-normal">m²</span>
                        </div>
                      ) : (
                        <div
                          data-testid="metric-surface-area-empty"
                          className="text-[12.5px] font-mono italic text-[var(--text-muted)]"
                        >
                          Chưa có dữ liệu
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Concrete Slabs & Stations Card */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
                      <div className="text-[11.5px] text-[var(--text-secondary)] font-semibold">
                        Tổng tấm BTXM
                      </div>
                      {totalSlabs != null ? (
                        <>
                          <div className="mt-1 text-[15.5px] font-extrabold font-mono tabular-nums text-[var(--foreground)]">
                            {totalSlabs.toLocaleString('vi-VN')}{' '}
                            <span className="text-[11.5px] font-normal text-[var(--text-muted)]">tấm</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                            {longitudinalSlabs} hàng × {normalizedParams.laneCount} dải ({normalizedParams.effectiveSlabLength || normalizedParams.slabLength}m)
                          </div>
                        </>
                      ) : (
                        <>
                          <div
                            data-testid="metric-slabs-empty"
                            className="mt-1 text-[13px] font-mono italic text-[var(--text-muted)]"
                          >
                            Chưa có dữ liệu
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            Cần B, số dải &amp; chiều dài tấm
                          </div>
                        </>
                      )}
                    </div>

                    <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
                      <div className="text-[11.5px] text-[var(--text-secondary)] font-semibold">
                        Cọc &amp; Phân đoạn
                      </div>
                      {stationCount != null && roadSegCount != null ? (
                        <>
                          <div className="mt-1 text-[15.5px] font-extrabold font-mono tabular-nums text-[var(--foreground)]">
                            {stationCount} <span className="text-[11.5px] font-normal text-[var(--text-muted)]">cọc</span>{' '}
                            / {roadSegCount} <span className="text-[11.5px] font-normal text-[var(--text-muted)]">đoạn</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                            Bước cọc L = {normalizedParams.segmentLength}m
                          </div>
                        </>
                      ) : (
                        <>
                          <div
                            data-testid="metric-stations-empty"
                            className="mt-1 text-[13px] font-mono italic text-[var(--text-muted)]"
                          >
                            Chưa có dữ liệu
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            Chưa có dữ liệu bước cọc
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* CRS & Spatial Telemetry Summary */}
                <div className="pt-3 border-t border-[var(--border)] space-y-2 text-[12px]">
                  <div className="font-extrabold text-[var(--text-secondary)] uppercase tracking-wider text-[11px]">
                    Hệ quy chiếu &amp; Nguồn dữ liệu
                  </div>
                  <div className="flex justify-between gap-2 py-1 border-b border-[var(--border-subtle)]">
                    <span className="text-[var(--text-muted)]">Nguồn dữ liệu đầu vào:</span>
                    <span className="font-mono font-bold text-[var(--foreground)] text-right">
                      {isWgs84Source
                        ? 'WGS-84 (EPSG:4326)'
                        : isCoordsSource
                        ? 'Tọa độ VN-2000'
                        : 'Bản vẽ CAD (.DXF)'}
                    </span>
                  </div>
                  {isWgs84Source ? (
                    <>
                      <div className="flex justify-between gap-2 py-1 border-b border-[var(--border-subtle)]">
                        <span className="text-[var(--text-muted)]">Hiển thị kỹ thuật VN-2000:</span>
                        <span className="font-mono text-[var(--success)] font-semibold tabular-nums text-right">
                          {isVn2000Ready
                            ? `VN-2000 (L₀ = ${centralMeridian}°, ${
                                Math.abs(Number(scaleFactor) - 0.9996) < 1e-4 ? 'Múi 6°' : 'Múi 3°'
                              })`
                            : 'Chưa cấu hình VN-2000 (Chỉ dùng WGS-84)'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 py-1 border-b border-[var(--border-subtle)]">
                        <span className="text-[var(--text-muted)]">Hệ tọa độ hiển thị GIS:</span>
                        <span className="font-mono text-[var(--info)] font-semibold text-right">WGS-84 (EPSG:4326)</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between gap-2 py-1 border-b border-[var(--border-subtle)]">
                        <span className="text-[var(--text-muted)]">Hệ tọa độ nguồn VN-2000:</span>
                        <span className="font-mono font-bold text-[var(--foreground)] tabular-nums text-right">
                          VN-2000 (L₀ = {stats.centralMeridian || centralMeridian}°, {
                            Math.abs(Number(stats.scaleFactor || scaleFactor) - 0.9996) < 1e-4
                              ? 'Múi 6°'
                              : 'Múi 3°'
                          })
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 py-1 border-b border-[var(--border-subtle)]">
                        <span className="text-[var(--text-muted)]">Hệ tọa độ chuyển đổi hiển thị:</span>
                        <span className="font-mono text-[var(--info)] font-semibold text-right">WGS-84 (EPSG:4326)</span>
                      </div>
                    </>
                  )}
                </div>

                {/* Official Engineering Export Actions */}
                <div className="pt-3 border-t border-[var(--border)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                      Xuất hồ sơ kỹ thuật
                    </span>
                    {isSurfaceAreaProvisional && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--warning)] font-bold whitespace-nowrap shrink-0">
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>Đang khóa chờ dựng lại B</span>
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleExportExcel}
                    disabled={isExcelExportBlocked}
                    title={getExportBlockedReason('excel') || 'Xuất Báo Cáo Khối Lượng (.XLSX - 3 Sheets)'}
                    className={`w-full py-2.5 px-4 rounded-xl font-bold text-[12.5px] flex items-center justify-center gap-2 transition-all border ${
                      isExcelExportBlocked
                        ? 'bg-[var(--disabled-bg)] text-[var(--disabled-fg)] border-[var(--border)] cursor-not-allowed opacity-75'
                        : 'rg-badge-success hover:opacity-90 cursor-pointer'
                    }`}
                  >
                    <FileSpreadsheet className="w-4 h-4 shrink-0" />
                    <span>Xuất Báo Cáo Khối Lượng (.XLSX)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportGeoJson}
                    disabled={isGeoJsonExportBlocked}
                    title={getExportBlockedReason('geojson') || 'Tải Dữ Liệu GeoJSON Chuẩn RFC 7946'}
                    className={`w-full py-2.5 px-4 rounded-xl font-bold text-[12.5px] flex items-center justify-center gap-2 transition-all border ${
                      isGeoJsonExportBlocked
                        ? 'bg-[var(--disabled-bg)] text-[var(--disabled-fg)] border-[var(--border)] cursor-not-allowed opacity-75'
                        : 'bg-[var(--surface-subtle)] hover:bg-[var(--hover-bg)] text-[var(--foreground)] border-[var(--border)] hover:border-[var(--border-strong)] cursor-pointer'
                    }`}
                  >
                    <Download className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
                    <span>Tải Dữ Liệu GeoJSON (RFC 7946)</span>
                  </button>

                  {onOpenRoadGuardDraftModal && (
                    <button
                      type="button"
                      onClick={onOpenRoadGuardDraftModal}
                      disabled={isSurfaceAreaProvisional}
                      className={`w-full py-2.5 px-4 rounded-xl font-bold text-[12.5px] flex items-center justify-center gap-2 transition-all border ${
                        isSurfaceAreaProvisional
                          ? 'bg-[var(--disabled-bg)] text-[var(--disabled-fg)] border-[var(--border)] cursor-not-allowed opacity-75'
                          : '[background:var(--cta-bg)] hover:[background:var(--cta-hover-bg)] text-[var(--cta-fg)] border-[var(--accent-border)] shadow-xs cursor-pointer'
                      }`}
                    >
                      <Compass className="w-4 h-4 shrink-0" />
                      <span>Xuất RoadGuard Draft (.JSON)</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}

        {/* ════════════ TAB 2: GIS & CAD LAYERS ════════════ */}
        {activeSubTab === 'layers' && (
          <div className="space-y-4">
            {/* GIS Map Layer Toggles */}
            <div className="space-y-2">
              <div className="text-[11.5px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                Lớp Chuyên Đề Bản Đồ GIS
              </div>
              <div className="space-y-1.5">
                {[
                  {
                    key: 'surface',
                    label: 'Dải mặt đường (RoadSurface)',
                    desc:
                      roadWidthVal != null
                        ? `Đa giác mặt đường B = ${roadWidthVal}m`
                        : 'Chưa có dữ liệu bề rộng B',
                    color: '#38BDF8',
                  },
                  {
                    key: 'slabs',
                    label: 'Tấm BTXM & Khe co giãn',
                    desc:
                      normalizedParams.effectiveSlabLength && normalizedParams.laneCount
                        ? `Chia tấm L = ${normalizedParams.effectiveSlabLength}m × ${normalizedParams.laneCount} dải`
                        : 'Chưa có dữ liệu chia tấm',
                    color: '#F59E0B',
                  },
                  {
                    key: 'slabLabels',
                    label: 'Nhãn mã tấm BTXM (S-001...)',
                    desc: 'Hiển thị ở mức phóng đại lớn (Zoom ≥ 18)',
                    color: '#22B7C9',
                  },
                  {
                    key: 'centerline',
                    label: 'Tim tuyến chính & Nhánh',
                    desc: 'Trục hình học chuẩn hóa từ CAD/VN-2000',
                    color: '#FACC15',
                  },
                  {
                    key: 'edges',
                    label: 'Mép biên mặt đường (Road Edges)',
                    desc: 'Đường biên trái/phải của hành lang tuyến',
                    color: '#F97316',
                  },
                  {
                    key: 'stations',
                    label: 'Cọc lý trình (Km0+000...)',
                    desc:
                      normalizedParams.segmentLength != null
                        ? `Bước cọc tiêu chuẩn ${normalizedParams.segmentLength}m`
                        : 'Chưa có dữ liệu bước cọc',
                    color: '#10B981',
                  },
                  {
                    key: 'vertices',
                    label: 'Đỉnh hình học (Vertices)',
                    desc: 'Các điểm ngoặt trên tim tuyến',
                    color: '#A855F7',
                  },
                ].map((item) => {
                  const isVisible = Boolean(layerVisibility[item.key])
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onToggleLayer && onToggleLayer(item.key)}
                      className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
                        isVisible
                          ? 'bg-[var(--surface-subtle)] border-[var(--border)] hover:border-[var(--border-strong)] text-[var(--foreground)]'
                          : 'bg-transparent border-[var(--border-subtle)] text-[var(--text-muted)] opacity-70 hover:opacity-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3 h-3 rounded-sm shrink-0 border border-black/15"
                          style={{ backgroundColor: item.color }}
                        />
                        <div className="min-w-0">
                          <div className="text-[12px] font-bold truncate">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {item.desc}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`p-1 rounded-md shrink-0 ${
                          isVisible
                            ? 'text-[var(--accent-ink)] bg-[var(--accent-subtle)]'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {isVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* CAD Layer Manager (Single scroll — no inner max-h overflow) */}
            <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                  Các Layer Bản Vẽ CAD ({activeLayerStats.length})
                </span>
                {activeLayerStats.length > 0 && onToggleAllCadLayers && (
                  <div className="flex items-center gap-1 text-[11px] shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onToggleAllCadLayers(
                          true,
                          activeLayerStats.map((l) => l.name)
                        )
                      }
                      className="rg-btn px-2 py-0.5 text-[11px]"
                    >
                      Hiện hết
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onToggleAllCadLayers(
                          false,
                          activeLayerStats.map((l) => l.name)
                        )
                      }
                      className="rg-btn px-2 py-0.5 text-[11px]"
                    >
                      Ẩn hết
                    </button>
                  </div>
                )}
              </div>

              {activeLayerStats.length === 0 ? (
                <div className="p-4 rounded-xl bg-[var(--surface-subtle)] border border-dashed border-[var(--border)] text-center text-[12px] text-[var(--text-muted)]">
                  Nạp bản vẽ <code className="font-mono">.dxf</code> để xem thống kê và chọn layer tim tuyến từ CAD.
                </div>
              ) : (
                <>
                  {/* Search input */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={layerSearch}
                      onChange={(e) => setLayerSearch(e.target.value)}
                      placeholder="Tìm tên layer (VD: TIM, MEPNHUA...)"
                      className="rg-field w-full pl-8 pr-3 text-[12px]"
                    />
                  </div>

                  {/* Category Filter Pills */}
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(LAYER_CATEGORIES).map(([key, cat]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setLayerCategory(key)}
                        className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                          layerCategory === key
                            ? '[background:var(--cta-bg)] text-[var(--cta-fg)]'
                            : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--foreground)] border border-[var(--border)]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  {/* Layer List (Flows naturally in single panel scroll) */}
                  <div className="space-y-1.5">
                    {filteredCadLayers.map((layer) => {
                      const isVis = Boolean(cadLayerVisibility[layer.name])
                      const isLoadingLayer = Boolean(loadingLayers[layer.name])
                      const isSelectedCenterline = selectedCadLayer === layer.name
                      return (
                        <div
                          key={layer.name}
                          className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                            isSelectedCenterline
                              ? 'bg-[var(--selected-bg)] border-[var(--selected-border)]'
                              : isVis
                              ? 'bg-[var(--surface-subtle)] border-[var(--info-border)]'
                              : 'bg-[var(--surface-subtle)]/50 border-[var(--border)]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[12px] font-mono font-bold text-[var(--foreground)] truncate">
                                {layer.name}
                              </span>
                              <span className="px-1.5 py-0.5 rounded-full border rg-badge-info text-[10px] font-mono tabular-nums font-bold whitespace-nowrap shrink-0">
                                {layer.count}
                              </span>
                            </div>
                            {onSelectCadLayerForParse && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectCadLayerForParse(
                                    isSelectedCenterline ? '' : layer.name
                                  )
                                }
                                className={`mt-1 inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${
                                  isSelectedCenterline
                                    ? 'text-[var(--accent-ink)] font-bold'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--accent-ink)]'
                                }`}
                              >
                                <Sparkles className="w-3 h-3 shrink-0" />
                                <span>
                                  {isSelectedCenterline
                                    ? 'Đang chọn làm Tim tuyến'
                                    : 'Chọn làm Tim tuyến'}
                                </span>
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={isLoadingLayer}
                            onClick={() => onToggleCadLayer && onToggleCadLayer(layer.name, layer.category)}
                            className={`p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                              isVis
                                ? 'rg-badge-info'
                                : 'bg-[var(--surface-raised)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--foreground)]'
                            }`}
                            title={isVis ? 'Ẩn layer phụ trên GIS' : 'Nạp và hiện layer phụ trên GIS'}
                          >
                            {isLoadingLayer ? (
                              <RefreshCw className="w-4 h-4 animate-spin" />
                            ) : isVis ? (
                              <Eye className="w-4 h-4" />
                            ) : (
                              <EyeOff className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* ════════════ TAB 3: SEGMENTS ════════════ */}
        {activeSubTab === 'segments' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11.5px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                  Phân Đoạn Khảo Sát &amp; Thi Công
                </div>
                <div className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                  Hoàn thành {completedCount} / {dynamicSegments.length} phân đoạn ({progressPct}%)
                </div>
              </div>
              {dynamicSegments.length > 0 && (
                <div className="flex items-center gap-1 text-[11px] shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onSelectAllSegments &&
                      onSelectAllSegments(dynamicSegments.map((s) => s.id))
                    }
                    className="rg-btn px-2 py-1 text-[11px]"
                  >
                    Chọn hết
                  </button>
                  <button
                    type="button"
                    onClick={() => onClearAllSegments && onClearAllSegments()}
                    className="rg-btn px-2 py-1 text-[11px]"
                  >
                    Bỏ chọn
                  </button>
                </div>
              )}
            </div>

            {dynamicSegments.length > 0 && (
              <div className="w-full h-2 rounded-full bg-[var(--loading-track)] border border-[var(--border)] overflow-hidden">
                <div
                  className="h-full [background:var(--loading-fill)] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}

            {dynamicSegments.length === 0 ? (
              <div className="p-5 rounded-xl bg-[var(--surface-subtle)] border border-dashed border-[var(--border)] text-center text-[12px] text-[var(--text-muted)]">
                Chưa có danh sách phân đoạn. Hãy phân tích bản vẽ CAD hoặc tọa độ để chia phân đoạn tự động.
              </div>
            ) : (
              <div className="space-y-2">
                {dynamicSegments.map((seg) => {
                  const isDone = completedSegments.includes(seg.id)
                  return (
                    <div
                      key={seg.id}
                      className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-2.5 ${
                        isDone
                          ? 'bg-[var(--success-subtle)] border-[var(--success-border)]'
                          : 'bg-[var(--surface-subtle)] border-[var(--border)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleSegment && onToggleSegment(seg.id)}
                        className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        {isDone ? (
                          <CheckSquare className="w-4 h-4 text-[var(--success)] shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[12.5px] font-bold font-mono text-[var(--foreground)]">
                              {seg.id}
                            </span>
                            <span className="text-[11px] font-mono text-[var(--accent-ink)] font-semibold tabular-nums">
                              ({seg.length}m)
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] font-mono tabular-nums truncate">
                            {seg.range}
                          </div>
                        </div>
                      </button>

                      {onFocusSegment && (
                        <button
                          type="button"
                          onClick={() => onFocusSegment(seg.id)}
                          className="rg-btn px-2.5 py-1 text-[11px] shrink-0"
                          title={`Định vị ${seg.id} trên bản đồ GIS`}
                        >
                          <Navigation className="w-3 h-3 text-[var(--accent-ink)] shrink-0" />
                          <span>Định vị</span>
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* ════════════ TAB 4: BIDIRECTIONAL CRS & COORDINATE SCHEDULE ════════════ */}
        {activeSubTab === 'coords' && (
          <div className="space-y-4 select-text">
            {/* Coordinate Display Mode Selector */}
            <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                Chế Độ Hiển Thị Hệ Tọa Độ
              </div>
              <div className="text-[11.5px] text-[var(--text-secondary)] leading-snug">
                {isWgs84Source ? (
                  <span>
                    Nguồn đầu vào: <strong className="text-[var(--info)]">WGS-84 (EPSG:4326)</strong>. VN-2000 là hệ tọa độ chuyển đổi để phục vụ kiểm tra kỹ thuật.
                  </span>
                ) : (
                  <span>
                    Nguồn đầu vào: <strong className="text-[var(--foreground)]">VN-2000 (L₀={centralMeridian}°)</strong>. MapLibre hiển thị trên hệ tọa độ chuyển đổi WGS-84.
                  </span>
                )}
              </div>
              <select
                value={coordDisplayMode}
                onChange={(e) =>
                  onCoordDisplayModeChange &&
                  onCoordDisplayModeChange(e.target.value)
                }
                className="rg-field w-full text-[12px] cursor-pointer"
              >
                <option value="DUAL">Song song WGS-84 &amp; VN-2000</option>
                <option value="VN2000">Chỉ hiển thị VN-2000 (X Bắc, Y Đông)</option>
                <option value="WGS84">Chỉ hiển thị WGS-84 (Longitude, Latitude)</option>
              </select>

              {isVn2000Ready ? (
                <div className="text-[11.5px] font-mono text-[var(--success)] font-semibold">
                  ✓ Đang cấu hình VN-2000: L₀ = {centralMeridian}°, Múi{' '}
                  {Math.abs(Number(scaleFactor) - 0.9996) < 1e-4 ? '6° (0.9996)' : '3° (0.9999)'}
                </div>
              ) : (
                <div className="rg-alert rg-alert-warn text-[11px] py-1.5">
                  Chưa cấu hình hệ quy chiếu VN-2000 (cần kinh tuyến trục L₀ &amp; múi chiếu ở cột trái). Không thể quy đổi sang VN-2000.
                </div>
              )}
            </div>

            {/* Interactive Bidirectional Point Converter */}
            <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--accent-ink)]">
                Chuyển Đổi Hai Chiều WGS-84 ↔ VN-2000
              </div>

              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] text-[11.5px]">
                <button
                  type="button"
                  onClick={() => setConvDirection('WGS84_TO_VN2000')}
                  className={`py-1 px-1.5 rounded-md font-bold cursor-pointer transition-colors ${
                    convDirection === 'WGS84_TO_VN2000'
                      ? 'bg-[var(--surface-raised)] text-[var(--accent-ink)] shadow-2xs border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] border border-transparent'
                  }`}
                >
                  WGS-84 → VN-2000
                </button>
                <button
                  type="button"
                  onClick={() => setConvDirection('VN2000_TO_WGS84')}
                  className={`py-1 px-1.5 rounded-md font-bold cursor-pointer transition-colors ${
                    convDirection === 'VN2000_TO_WGS84'
                      ? 'bg-[var(--surface-raised)] text-[var(--accent-ink)] shadow-2xs border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] border border-transparent'
                  }`}
                >
                  VN-2000 → WGS-84
                </button>
              </div>

              {convDirection === 'WGS84_TO_VN2000' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      Longitude (Kinh độ °)
                    </label>
                    <input
                      type="number"
                      step="0.00001"
                      value={convLon}
                      onChange={(e) => setConvLon(e.target.value)}
                      className="rg-field w-full font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      Latitude (Vĩ độ °)
                    </label>
                    <input
                      type="number"
                      step="0.00001"
                      value={convLat}
                      onChange={(e) => setConvLat(e.target.value)}
                      className="rg-field w-full font-mono text-[12px]"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      X Bắc (Northing - m)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={convXNorth}
                      onChange={(e) => setConvXNorth(e.target.value)}
                      className="rg-field w-full font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                      Y Đông (Easting - m)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={convYEast}
                      onChange={(e) => setConvYEast(e.target.value)}
                      className="rg-field w-full font-mono text-[12px]"
                    />
                  </div>
                </div>
              )}

              <div className="p-2.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-[12px] font-mono space-y-1">
                {!liveConversionResult.valid ? (
                  <div className="text-[var(--warning)] font-sans text-[11.5px]">
                    {liveConversionResult.error}
                  </div>
                ) : convDirection === 'WGS84_TO_VN2000' ? (
                  <>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Kết quả VN-2000 (L₀={liveConversionResult.centralMeridian}°, Múi{' '}
                      {liveConversionResult.zoneType}):
                    </div>
                    <div>
                      X Bắc:{' '}
                      <strong className="text-[var(--accent-ink)]">
                        {liveConversionResult.xNorth.toLocaleString('en-US', {
                          minimumFractionDigits: 3,
                          maximumFractionDigits: 3,
                        })}{' '}
                        m
                      </strong>
                    </div>
                    <div>
                      Y Đông:{' '}
                      <strong className="text-[var(--success)]">
                        {liveConversionResult.yEast.toLocaleString('en-US', {
                          minimumFractionDigits: 3,
                          maximumFractionDigits: 3,
                        })}{' '}
                        m
                      </strong>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Kết quả WGS-84 (EPSG:4326):
                    </div>
                    <div>
                      Lon:{' '}
                      <strong className="text-[var(--info)]">
                        {liveConversionResult.lon.toFixed(8)}°
                      </strong>
                    </div>
                    <div>
                      Lat:{' '}
                      <strong className="text-[var(--info)]">
                        {liveConversionResult.lat.toFixed(8)}°
                      </strong>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Station & Vertex Coordinate Schedule Table (RoadGuard .rg-table, single scroll) */}
            <div className="pt-3 border-t border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                  Bảng Tọa Độ Cọc &amp; Đỉnh Tuyến
                </span>
                <div className="flex items-center gap-1 text-[11px] shrink-0">
                  <button
                    type="button"
                    onClick={() => setScheduleType('stations')}
                    className={`px-2 py-0.5 rounded-md font-bold cursor-pointer whitespace-nowrap ${
                      scheduleType === 'stations'
                        ? '[background:var(--cta-bg)] text-[var(--cta-fg)]'
                        : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]'
                    }`}
                  >
                    Cọc Km
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleType('vertices')}
                    className={`px-2 py-0.5 rounded-md font-bold cursor-pointer whitespace-nowrap ${
                      scheduleType === 'vertices'
                        ? '[background:var(--cta-bg)] text-[var(--cta-fg)]'
                        : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border border-[var(--border)]'
                    }`}
                  >
                    Đỉnh V
                  </button>
                </div>
              </div>

              {coordinateScheduleRows.length === 0 ? (
                <div className="p-4 rounded-xl bg-[var(--surface-subtle)] border border-dashed border-[var(--border)] text-center text-[12px] text-[var(--text-muted)]">
                  Chưa có dữ liệu tuyến để lập bảng tọa độ.
                </div>
              ) : (
                <div className="rg-table-wrap">
                  <table className="rg-table text-[11px]">
                    <thead>
                      <tr>
                        <th className="py-2 px-2.5">Điểm</th>
                        <th className="py-2 px-2.5">Tọa độ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {coordinateScheduleRows.map((row) => (
                        <tr key={row.code}>
                          <td className="py-2 px-2.5 align-top whitespace-nowrap font-mono">
                            <div className="font-bold text-[var(--foreground)]">{row.code}</div>
                            {row.distMeters !== null && (
                              <div className="text-[10px] text-[var(--text-muted)]">{row.distMeters} m</div>
                            )}
                          </td>
                          <td className="py-2 px-2.5 font-mono space-y-0.5">
                            {(coordDisplayMode === 'DUAL' || coordDisplayMode === 'WGS84') && (
                              <div className="text-[var(--text-secondary)]">
                                <span className="text-[var(--info)] font-semibold">
                                  {row.lon.toFixed(6)}, {row.lat.toFixed(6)}
                                </span>
                              </div>
                            )}
                            {(coordDisplayMode === 'DUAL' || coordDisplayMode === 'VN2000') && (
                              <div>
                                {row.vn2000 ? (
                                  <span className="text-[var(--text-secondary)]">
                                    X=<strong className="text-[var(--accent-ink)]">{row.vn2000.xNorth.toFixed(2)}</strong>{' '}
                                    Y=<strong className="text-[var(--success)]">{row.vn2000.yEast.toFixed(2)}</strong>
                                  </span>
                                ) : (
                                  <span className="text-[var(--warning)] font-sans">Chưa cấu hình VN-2000</span>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
