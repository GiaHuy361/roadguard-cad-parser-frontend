import { useState, useMemo, useEffect, useRef } from 'react'
import {
  X,
  Download,
  Copy,
  Check,
  ShieldCheck,
  AlertTriangle,
  FileJson,
  CheckCircle2,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  buildRoadGuardGeometryDraft,
  validateRoadGuardGeometryDraft,
} from '../utils/crsTransformEngine'
import {
  PAVEMENT_DESIGN_FIELD_SPECS,
  normalizeRoadParams,
} from '../utils/roadEngineeringBuilder'

// Module-scoped cache across modal toggles/remounts
export const modalUserSurveyWidthsMap = new Map()
export const modalUserRoadCodeMap = new Map()

const fallbackDrawingIdMap = new WeakMap()

export function getStudioDrawingLoadId(data, propDrawingLoadId) {
  if (propDrawingLoadId) return String(propDrawingLoadId)
  if (data?.drawingLoadId) return String(data.drawingLoadId)
  if (data?._drawingLoadId) return String(data._drawingLoadId)
  if (data?._loadId) return String(data._loadId)
  if (data?.properties?.drawingLoadId) return String(data.properties.drawingLoadId)
  if (!data || typeof data !== 'object') return ''
  if (!fallbackDrawingIdMap.has(data)) {
    fallbackDrawingIdMap.set(
      data,
      `drawing-load-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
    )
  }
  return fallbackDrawingIdMap.get(data)
}

export function getCenterlineStableId(feature, idx = 0) {
  if (!feature) return `line_${idx}`

  // 1. Explicit AutoCAD entity handle if present
  const handle = feature.properties?.handle ? `h:${feature.properties.handle}` : null

  // 2. Explicit feature ID if present and non-empty
  const fid = feature.id ? `id:${feature.id}` : null

  // 3. Name or segment (for provenance and human debugging)
  const nameOrSeg =
    feature.properties?.segmentId ||
    feature.properties?.segment ||
    feature.properties?.name ||
    feature.properties?.roadName ||
    feature.properties?.layer ||
    ''

  // 4. Geometric coordinate fingerprint (first pt, last pt, vertex count)
  let geomSig = ''
  const coords = feature.geometry?.coordinates
  if (Array.isArray(coords) && coords.length > 0) {
    const p0 = coords[0]
    const pN = coords[coords.length - 1]
    if (Array.isArray(p0) && Array.isArray(pN)) {
      const x0 = Number(p0[0]).toFixed(4)
      const y0 = Number(p0[1]).toFixed(4)
      const xN = Number(pN[0]).toFixed(4)
      const yN = Number(pN[1]).toFixed(4)
      geomSig = `coords:[${x0},${y0}->${xN},${yN}#${coords.length}]`
    }
  }

  // To guarantee differentiation between multiple centerlines in the same drawing
  // even when they share the exact same name, segment, or layer:
  // We ALWAYS combine the identity discriminant with geometry signature and stable feature index.
  const baseIdentifier = handle || fid || (nameOrSeg ? `name:${nameOrSeg}` : `feat_${idx}`)

  if (geomSig) {
    return `${baseIdentifier}::${geomSig}::idx_${idx}`
  }

  return `${baseIdentifier}::idx_${idx}`
}

export function getDrawingIdentity(data) {
  return getStudioDrawingLoadId(data)
}

export default function RoadGuardDraftExportModal({
  isOpen,
  onClose,
  geoJsonData,
  drawingLoadId = null,
  roadParams,
  isSurfaceAreaProvisional = false,
  analyzedRoadWidth = null,
  isCrsStale = false,
  crsLifecycleState = 'VALID_APPLIED',
}) {
  const activeCenterlineFeature = useMemo(() => {
    if (!geoJsonData?.features) return null
    return (
      geoJsonData.features.find(
        (f) =>
          f.geometry?.type === 'LineString' &&
          (f.properties?.type === 'Centerline' ||
            f.properties?.layer === 'TIM_TUYEN_CHINH')
      ) ||
      geoJsonData.features.find((f) => f.geometry?.type === 'LineString') ||
      null
    )
  }, [geoJsonData])

  const allLineStringFeatures = useMemo(() => {
    if (!geoJsonData?.features) return []
    return geoJsonData.features.filter(
      (f) =>
        f.geometry?.type === 'LineString' &&
        f.properties?.type !== 'RoadEdge' &&
        f.properties?.type !== 'ContractionJoint' &&
        f.properties?.type !== 'ExpansionJoint' &&
        f.properties?.type !== 'DroneSegment' &&
        f.properties?.type !== 'DroneCompletedSegment'
    )
  }, [geoJsonData])

  const [selectedFeatureIdx, setSelectedFeatureIdx] = useState(0)
  const [sourceCrs, setSourceCrs] = useState(32648)
  const [roadCode, setRoadCode] = useState('')
  const [roadName, setRoadName] = useState('')
  const [changeReason, setChangeReason] = useState(
    'Nhập bình đồ tuyến chuẩn hóa từ CAD & GIS STUDIO'
  )
  const [stationOriginMeters, setStationOriginMeters] = useState('0')
  const [surveyWidthMeters, setSurveyWidthMeters] = useState('')
  const [copied, setCopied] = useState(false)

  const chosenFeature =
    allLineStringFeatures[selectedFeatureIdx] || activeCenterlineFeature

  const activeDrawingId = useMemo(
    () => getStudioDrawingLoadId(geoJsonData, drawingLoadId),
    [geoJsonData, drawingLoadId]
  )
  const centerlineStableId = useMemo(
    () => getCenterlineStableId(chosenFeature, selectedFeatureIdx),
    [chosenFeature, selectedFeatureIdx]
  )
  const compositeKey = `${activeDrawingId}::${centerlineStableId}`

  if (typeof window !== 'undefined') {
    window.__lastModalDebug = {
      activeDrawingId,
      centerlineStableId,
      compositeKey,
      drawingLoadId,
      hasGeoJsonData: !!geoJsonData,
    }
  }

  useEffect(() => {
    if (!isOpen) return

    const props = chosenFeature?.properties || geoJsonData?.crsMetadata || {}

    // 1. Road code: retain engineer confirmed code on the SAME drawing & centerline, else initialize from drawing
    const savedCode = modalUserRoadCodeMap.get(compositeKey)
    if (savedCode !== undefined) {
      setRoadCode(savedCode)
    } else {
      const initialCode =
        chosenFeature?.properties?.roadCode ||
        geoJsonData?.roadCode ||
        ''
      setRoadCode(initialCode)
    }

    const initialName =
      chosenFeature?.properties?.roadName ||
      chosenFeature?.properties?.name ||
      geoJsonData?.roadName ||
      ''
    setRoadName(initialName)

    // 2. Survey width: retain engineer entered survey width on the SAME drawing & centerline
    const savedWidth = modalUserSurveyWidthsMap.get(compositeKey)
    if (savedWidth !== undefined) {
      setSurveyWidthMeters(savedWidth)
    } else {
      const evidenceSurveyWidth =
        chosenFeature?.properties?.surveyWidthMeters != null && Number(chosenFeature.properties.surveyWidthMeters) > 0
          ? Number(chosenFeature.properties.surveyWidthMeters)
          : geoJsonData?.surveyWidthMeters != null && Number(geoJsonData.surveyWidthMeters) > 0
          ? Number(geoJsonData.surveyWidthMeters)
          : roadParams?.surveyWidthMeters != null && Number(roadParams.surveyWidthMeters) > 0
          ? Number(roadParams.surveyWidthMeters)
          : null

      setSurveyWidthMeters(evidenceSurveyWidth != null ? String(evidenceSurveyWidth) : '')
    }

    if (props.recommendedUtmSrid === 32649) {
      setSourceCrs(32649)
    } else {
      setSourceCrs(32648)
    }
  }, [isOpen, chosenFeature, geoJsonData, roadParams?.surveyWidthMeters, compositeKey])

  const centerlineWgs84 = useMemo(() => {
    const coords = chosenFeature?.geometry?.coordinates || []
    return coords
      .filter((c) => Array.isArray(c) && c.length >= 2)
      .map((c) => [Number(c[0]), Number(c[1])])
  }, [chosenFeature])

  const effectiveWidth =
    roadParams?.roadWidth != null && Number(roadParams.roadWidth) > 0
      ? Number(roadParams.roadWidth)
      : analyzedRoadWidth != null && Number(analyzedRoadWidth) > 0
      ? Number(analyzedRoadWidth)
      : null

  const draftBuildResult = useMemo(() => {
    if (!centerlineWgs84 || centerlineWgs84.length < 2) {
      return {
        valid: false,
        errors: ['Chưa có hình học LineString hợp lệ (cần tối thiểu 2 điểm).'],
        draft: null,
        utmLengthMeters: 0,
      }
    }
    return buildRoadGuardGeometryDraft({
      centerlineWgs84,
      sourceCrs: Number(sourceCrs),
      stationOriginMeters: Number(stationOriginMeters),
      changeReason,
      roadWidth: effectiveWidth,
      surveyWidthMeters: Number(surveyWidthMeters),
      roadCode,
      roadName,
    })
  }, [
    centerlineWgs84,
    sourceCrs,
    stationOriginMeters,
    changeReason,
    effectiveWidth,
    surveyWidthMeters,
    roadCode,
    roadName,
  ])

  const contractCheck = useMemo(() => {
    if (!draftBuildResult.draft) {
      return { valid: false, errors: draftBuildResult.errors || [] }
    }
    return validateRoadGuardGeometryDraft(
      draftBuildResult.draft,
      Number(sourceCrs)
    )
  }, [draftBuildResult, sourceCrs])

  const hasValidSurveyWidth =
    surveyWidthMeters !== '' &&
    !isNaN(Number(surveyWidthMeters)) &&
    Number(surveyWidthMeters) > 0

  const isExportBlocked =
    crsLifecycleState === 'ANALYZING' ||
    isSurfaceAreaProvisional ||
    isCrsStale ||
    crsLifecycleState === 'UNCONFIGURED' ||
    crsLifecycleState === 'INVALID_CONFIG' ||
    !hasValidSurveyWidth ||
    !contractCheck.valid

  const getExportBlockedReason = () => {
    if (crsLifecycleState === 'ANALYZING') {
      return 'Hệ thống đang phân tích bản vẽ CAD. Không thể xuất RoadGuard Draft trong lúc phân tích.'
    }
    if (crsLifecycleState === 'UNCONFIGURED') {
      return 'Hệ quy chiếu VN-2000 chưa được xác định. Vui lòng cấu hình L₀ trước khi tạo RoadGuard Draft.'
    }
    if (crsLifecycleState === 'INVALID_CONFIG') {
      return 'Tham số CRS không hợp lệ.'
    }
    if (isCrsStale) {
      return 'Cấu hình CRS đã thay đổi (STALE). Hãy bấm Phân Tích Lại trước khi xuất.'
    }
    if (isSurfaceAreaProvisional) {
      return `Bề rộng mặt đường đã đổi (${analyzedRoadWidth}m → ${effectiveWidth}m). Hãy cập nhật bề rộng trước khi xuất draft.`
    }
    if (!hasValidSurveyWidth) {
      return 'Chưa khai báo bề rộng khảo sát (surveyWidthMeters). Kỹ sư cần nhập bề rộng khảo sát hợp lệ (> 0m) để mở khóa xuất draft.'
    }
    if (!contractCheck.valid) {
      return 'Dữ liệu chưa thỏa mãn hợp đồng GeometryDraftInput: ' + contractCheck.errors.join('; ')
    }
    return null
  }

  const isSyntheticSample = useMemo(() => {
    return Boolean(
      chosenFeature?.properties?.isSyntheticSample ||
      chosenFeature?.properties?.roadCode === 'GEO-GJ-20261025-01' ||
      String(chosenFeature?.properties?.warning || '').includes('MINH HỌA') ||
      geoJsonData?.isSyntheticSample ||
      geoJsonData?.properties?.isSyntheticSample
    )
  }, [chosenFeature, geoJsonData])

  if (!isOpen) return null

  const handleCopyDraft = () => {
    if (isSurfaceAreaProvisional) {
      toast.error(
        'Vui lòng phân tích lại bề rộng mặt đường trước khi xuất RoadGuard Draft chính thức.'
      )
      return
    }
    if (!contractCheck.valid || !draftBuildResult.draft) {
      toast.error(
        contractCheck.errors?.[0] ||
          'Dữ liệu chưa đạt hợp đồng đầu vào RoadGuard.'
      )
      return
    }
    const text = JSON.stringify(draftBuildResult.draft, null, 2)
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      toast.success('Đã sao chép JSON RoadGuard GeometryDraftInput!')
      setTimeout(() => setCopied(false), 2000)
    })
  }

  const handleDownloadDraft = () => {
    if (isSurfaceAreaProvisional) {
      toast.error(
        'Vui lòng phân tích lại bề rộng mặt đường trước khi xuất RoadGuard Draft chính thức.'
      )
      return
    }
    if (!contractCheck.valid || !draftBuildResult.draft) {
      toast.error(
        contractCheck.errors?.[0] ||
          'Dữ liệu chưa đạt hợp đồng đầu vào RoadGuard.'
      )
      return
    }
    const blob = new Blob([JSON.stringify(draftBuildResult.draft, null, 2)], {
      type: 'application/json;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const safeCode = (roadCode || 'ROAD_DRAFT')
      .trim()
      .replace(/[^A-Za-z0-9_-]/g, '_')
    a.download = `${safeCode}_RoadGuard_GeometryDraft.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    toast.success('Đã tải tệp JSON tương thích RoadGuard GeometryDraftInput!')
  }

  return (
    <div role="dialog" data-testid="roadguard-draft-modal" className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 select-none">
      <div className="w-full max-w-3xl max-h-[90vh] bg-[var(--surface-raised)] border border-[var(--border)] rounded-2xl shadow-[var(--shadow-floating)] flex flex-col overflow-hidden text-[var(--foreground)]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[var(--surface-subtle)] border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-subtle)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-ink)] shrink-0">
              <FileJson className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[14px] font-extrabold tracking-wide uppercase text-[var(--foreground)]">
                Xuất JSON Tương Thích RoadGuard (GeometryDraftInput)
              </h3>
              <p className="text-[11.5px] text-[var(--text-secondary)]">
                Chuẩn hóa theo hợp đồng đầu vào nhánh{' '}
                <code className="font-mono text-[var(--accent-ink)] font-semibold">
                  sourceKind = &quot;COORDINATES&quot;
                </code>{' '}
                (UTM EPSG:32648 / EPSG:32649)
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="modal-close-btn"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 select-text">
          {/* Synthetic Test Benchmark Notice */}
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
          {allLineStringFeatures.length > 1 && (
            <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-1.5">
              <label className="block text-[11.5px] font-bold text-[var(--accent-ink)] uppercase">
                Chọn LineString làm tim tuyến xuất RoadGuard Draft (
                {allLineStringFeatures.length} tuyến):
              </label>
              <select
                value={selectedFeatureIdx}
                onChange={(e) => setSelectedFeatureIdx(Number(e.target.value))}
                data-testid="centerline-feature-select"
                className="rg-field w-full text-[12.5px] cursor-pointer"
              >
                {allLineStringFeatures.map((f, idx) => (
                  <option key={idx} value={idx}>
                    #{idx + 1} –{' '}
                    {f.properties?.name ||
                      f.properties?.roadName ||
                      f.properties?.layer ||
                      'LineString'}{' '}
                    ({f.geometry?.coordinates?.length || 0} đỉnh)
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Form Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
                Mã tuyến đường (<code className="font-mono">roadCode</code>){' '}
                <span className="text-[var(--danger)]">*</span>
              </label>
              <input
                type="text"
                maxLength={80}
                value={roadCode}
                onChange={(e) => {
                  const val = e.target.value
                  setRoadCode(val)
                  modalUserRoadCodeMap.set(compositeKey, val)
                }}
                placeholder="Nhập mã tuyến thực tế (tối đa 80 ký tự)..."
                data-testid="road-code-input"
                className="rg-field w-full font-mono text-[12.5px]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
                Tên tuyến đường (<code className="font-mono">roadName</code>)
              </label>
              <input
                type="text"
                maxLength={255}
                value={roadName}
                onChange={(e) => setRoadName(e.target.value)}
                placeholder="Tên tuyến đường (tùy chọn, <= 255 ký tự)"
                className="rg-field w-full text-[12.5px]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
                Hệ tọa độ phẳng dự án (<code className="font-mono">sourceCrs</code>)
              </label>
              <select
                value={sourceCrs}
                onChange={(e) => setSourceCrs(Number(e.target.value))}
                className="rg-field w-full font-mono text-[12px] cursor-pointer"
              >
                <option value={32648}>
                  32648 — EPSG:32648 (WGS 84 / UTM zone 48N)
                </option>
                <option value={32649}>
                  32649 — EPSG:32649 (WGS 84 / UTM zone 49N)
                </option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
                  Lý trình gốc (m)
                </label>
                <input
                  type="number"
                  step="1"
                  value={stationOriginMeters}
                  onChange={(e) => setStationOriginMeters(e.target.value)}
                  className="rg-field w-full font-mono text-[12.5px]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <label className="block text-[12px] font-semibold text-[var(--text-secondary)] truncate">
                    Bề rộng khảo sát (m) <span className="text-[var(--danger)]">*</span>
                  </label>
                  {!hasValidSurveyWidth && (
                    <span className="text-[10.5px] text-[var(--warning)] font-semibold whitespace-nowrap shrink-0">Chưa khai báo</span>
                  )}
                </div>
                <input
                  type="number"
                  step="0.5"
                  min={effectiveWidth ?? 0.5}
                  value={surveyWidthMeters}
                  onChange={(e) => {
                    const val = e.target.value
                    setSurveyWidthMeters(val)
                    modalUserSurveyWidthsMap.set(compositeKey, val)
                  }}
                  placeholder="Chưa có dữ liệu..."
                  data-testid="survey-width-input"
                  className={`rg-field w-full font-mono text-[12.5px] ${
                    !hasValidSurveyWidth ? '!border-[var(--warning)]' : ''
                  }`}
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
                Lý do tạo / cập nhật bản nháp (
                <code className="font-mono">changeReason</code>){' '}
                <span className="text-[var(--danger)]">*</span>
              </label>
              <input
                type="text"
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
                placeholder="Nhập lý do khởi tạo hình học tuyến..."
                className="rg-field w-full text-[12.5px]"
              />
            </div>
          </div>

          {/* Stale CRS Warning */}
          {isCrsStale && (
            <div className="rg-alert rg-alert-error text-[12px] items-center">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Cấu hình hệ tọa độ (L₀/k₀) đã thay đổi sau khi bóc tách. Vui lòng bấm <strong>Phân tích lại</strong> trước khi xuất RoadGuard Draft JSON.
              </span>
            </div>
          )}

          {/* Missing Survey Width Warning */}
          {!hasValidSurveyWidth && (
            <div
              data-testid="missing-survey-width-warning"
              className="rg-alert rg-alert-error text-[12px]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Chưa có dữ liệu bề rộng khảo sát:</strong> Bản vẽ chưa khai báo trường <code>surveyWidthMeters</code>. Kỹ sư vui lòng nhập giá trị hợp lệ (&gt; 0m) vào ô bên trên để mở khóa nút <strong>Sao chép JSON</strong> và <strong>Tải RoadGuard Draft</strong>.
              </span>
            </div>
          )}

          {/* Telemetry & Contract Status */}
          <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
              <div className="flex items-center gap-2">
                {contractCheck.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0" />
                )}
                <span className="text-[12.5px] font-bold text-[var(--foreground)]">
                  Kiểm tra hợp đồng GeometryEngine (14 quy tắc):
                </span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-md border text-[11px] font-mono font-bold whitespace-nowrap shrink-0 ${
                  contractCheck.valid ? 'rg-badge-success' : 'rg-badge-warning'
                }`}
              >
                {contractCheck.valid
                  ? 'PASS 14/14 RULES'
                  : `CHƯA ĐẠT (${contractCheck.errors.length} lỗi)`}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[12px] font-mono">
              <div className="p-2.5 rounded-lg bg-[var(--surface-raised)] border border-[var(--border)]">
                <span className="text-[var(--text-muted)] block text-[10.5px] font-sans">
                  Số đỉnh UTM hợp lệ:
                </span>
                <strong className="text-[var(--foreground)]">
                  {draftBuildResult.pointCount || 0} điểm
                </strong>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface-raised)] border border-[var(--border)]">
                <span className="text-[var(--text-muted)] block text-[10.5px] font-sans">
                  Chiều dài UTM (toOffsetMeters):
                </span>
                <strong className="text-[var(--accent-ink)]">
                  {Number(draftBuildResult.utmLengthMeters || 0).toFixed(6)} m
                </strong>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface-raised)] border border-[var(--border)]">
                <span className="text-[var(--text-muted)] block text-[10.5px] font-sans">
                  widthMeters / surveyWidth:
                </span>
                <strong className={hasValidSurveyWidth ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>
                  {effectiveWidth != null ? `${effectiveWidth}m` : 'Chưa có dữ liệu'} / {hasValidSurveyWidth ? `${surveyWidthMeters}m` : 'Chưa có dữ liệu'}
                </strong>
              </div>
            </div>

            {!contractCheck.valid && contractCheck.errors.length > 0 && (
              <ul className="text-[12px] text-[var(--warning)] space-y-1 list-disc list-inside pt-1">
                {contractCheck.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}
          </div>

          {/* Pavement Layout Handoff Reference Box */}
          <div
            data-testid="pavement-layout-handoff-note"
            className="p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-2 text-[12px]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-[var(--accent-ink)] uppercase tracking-wider text-[11px]">
                Hướng dẫn chuyển thông số sang Pavement Layout (RoadGuard)
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                POST .../pavement-plans
              </span>
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              Hợp đồng <code className="font-mono text-[var(--foreground)] font-semibold">GeometryDraftInput</code> chỉ nhận dữ liệu hình học tim tuyến (<code className="font-mono">coordinates</code>, <code className="font-mono">widthProfile</code>, <code className="font-mono">surveyWidthMeters</code>). Bốn thông số thiết kế BTXM thuộc đối tượng <code className="font-mono text-[var(--foreground)] font-semibold">layout</code> khi tạo <strong>Pavement Plan</strong> trên hệ thống RoadGuard chính — kỹ sư dùng bảng đối chiếu dưới đây (hoặc từ báo cáo Excel) để nhập lại ở màn hình <strong>Pavement Layout</strong> sau khi đã xác nhận tuyến:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 font-mono text-[11.5px]">
              {PAVEMENT_DESIGN_FIELD_SPECS.map((spec) => {
                const norm = normalizeRoadParams(roadParams)
                const fState = norm.pavementDesign?.fields?.[spec.key]
                return (
                  <div
                    key={spec.key}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-raised)] border border-[var(--border)] flex items-center justify-between gap-2"
                  >
                    <span className="text-[var(--text-muted)] truncate" title={spec.label}>
                      {spec.key}:
                    </span>
                    <strong className="text-[var(--foreground)] shrink-0">
                      {fState?.isProvided && fState?.valid
                        ? `${fState.value} (${spec.unit})`
                        : 'null (Chưa có dữ liệu)'}
                    </strong>
                  </div>
                )
              })}
            </div>
          </div>

          {/* JSON Preview */}
          {draftBuildResult.draft && (
            <div className="space-y-1.5">
              <div className="text-[11.5px] font-extrabold text-[var(--text-secondary)] uppercase tracking-wider">
                Xem trước Payload JSON (GeometryDraftInput):
              </div>
              <pre className="p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] text-[11.5px] font-mono text-[var(--foreground)] max-h-[220px] overflow-auto whitespace-pre-wrap">
                {JSON.stringify(draftBuildResult.draft, null, 2)}
              </pre>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[var(--surface-subtle)] border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-[11.5px] text-[var(--text-muted)]">
            Tệp JSON độc lập dùng để nhập thủ công vào hệ thống RoadGuard chính.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="copy-draft-btn"
              onClick={handleCopyDraft}
              disabled={isExportBlocked}
              title={getExportBlockedReason() || undefined}
              className="rg-btn px-3.5 py-2 text-[12px]"
            >
              {copied ? <Check className="w-4 h-4 text-[var(--success)] shrink-0" /> : <Copy className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />}
              <span>{copied ? 'Đã sao chép' : 'Sao chép JSON'}</span>
            </button>
            <button
              type="button"
              data-testid="download-draft-btn"
              onClick={handleDownloadDraft}
              disabled={isExportBlocked}
              title={getExportBlockedReason() || undefined}
              className="px-4 py-2 rounded-lg [background:var(--cta-bg)] hover:[background:var(--cta-hover-bg)] disabled:opacity-50 text-[var(--cta-fg)] text-[12px] font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Tải RoadGuard Draft (.json)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
