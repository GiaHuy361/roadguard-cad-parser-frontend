import { useState, useMemo } from 'react'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts'
import {
  ScanLine,
  Layers,
  Ruler,
  Compass,
  ArrowRightLeft,
  ChevronDown,
  Info,
  CheckCircle2,
} from 'lucide-react'

import {
  enrichGeoJsonWithEngineeringFeatures,
  normalizeRoadParams,
  getPolylineCumulativeDistances,
  formatChainage,
  hasExplicitVertexZ,
} from '../utils/roadEngineeringBuilder'

function CustomCrossSectionTooltip({ active, payload }) {
  if (active && payload && payload.length) {
    const data = payload[0].payload
    return (
      <div className="rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] px-3.5 py-2.5 shadow-[var(--shadow-floating)] font-sans text-[12px]">
        <p className="font-bold text-[var(--foreground)] mb-1">
          {data.pointName || (data.x < 0 ? 'Bên trái tim' : data.x > 0 ? 'Bên phải tim' : 'Tim tuyến')}
        </p>
        <p className="text-[var(--text-secondary)]">
          Khoảng cách ngang:{' '}
          <span className="text-[var(--accent-ink)] font-mono font-bold">
            {data.x > 0 ? `+${data.x}m` : `${data.x}m`}
          </span>
        </p>
        <p className="text-[var(--text-secondary)]">
          Cao độ Z:{' '}
          <span className="text-[var(--success)] font-mono font-bold">
            {data.elevation != null && Number.isFinite(Number(data.elevation))
              ? `${Number(data.elevation).toFixed(3)} m`
              : 'Chưa có dữ liệu'}
          </span>
        </p>
      </div>
    )
  }
  return null
}

export default function CrossSectionProfile({ geoJsonData, roadParams }) {
  const normalizedParams = useMemo(() => normalizeRoadParams(roadParams), [roadParams])

  const { profilePoints, hasAnyLongitudinalZ, crossSectionsByStation } = useMemo(() => {
    if (!geoJsonData?.features) {
      return { profilePoints: [], hasAnyLongitudinalZ: false, crossSectionsByStation: {} }
    }
    const { enrichedGeoJson } = enrichGeoJsonWithEngineeringFeatures(
      geoJsonData,
      normalizedParams
    )
    const features = enrichedGeoJson?.features || geoJsonData.features
    const csMap = geoJsonData?.crossSections || enrichedGeoJson?.crossSections || {}

    const stFeatures = features.filter(
      (f) => f.properties?.layerType === 'StationPoint' || f.properties?.type === 'StationMilestone'
    )

    let points = []
    if (stFeatures.length > 0) {
      points = stFeatures.map((f, idx) => {
        const coords = f.geometry?.coordinates || []
        const hasCoordZ = hasExplicitVertexZ(coords)
        const propElev = f.properties?.elevation
        const hasPropZ =
          propElev !== null &&
          propElev !== undefined &&
          propElev !== '' &&
          Number.isFinite(Number(propElev))
        const elevation = hasCoordZ
          ? Number(Number(coords[2]).toFixed(3))
          : hasPropZ
          ? Number(Number(propElev).toFixed(3))
          : null

        const distance =
          f.properties?.distance != null
            ? Number(f.properties.distance)
            : f.properties?.distMeters != null
            ? Number(f.properties.distMeters)
            : 0

        const name =
          f.properties?.stationName ||
          f.properties?.chainage ||
          f.properties?.name ||
          formatChainage(distance)

        return {
          id: idx,
          name,
          distance: Number(distance.toFixed(2)),
          elevation,
          lng: coords[0],
          lat: coords[1],
          crossSectionPoints: Array.isArray(f.properties?.crossSectionPoints)
            ? f.properties.crossSectionPoints
            : Array.isArray(csMap[name])
            ? csMap[name]
            : null,
        }
      })
    } else {
      // Fall back to centerline vertices when station step (segmentLength) is not configured
      const clFeature = features.find(
        (f) =>
          (f.id === 'road-centerline-main' ||
            f.properties?.layer === 'TIM_TUYEN_CHINH' ||
            (!f.properties?.isBranch &&
              (f.properties?.type === 'Centerline' || f.properties?.layerType === 'Centerline'))) &&
          f.geometry?.type === 'LineString' &&
          Array.isArray(f.geometry?.coordinates) &&
          f.geometry.coordinates.length >= 2
      )
      if (clFeature) {
        const coords = clFeature.geometry.coordinates
        const totalPlanar = Number(enrichedGeoJson?.totalLengthMeters || geoJsonData?.totalLengthMeters || 0)
        const { dists } = getPolylineCumulativeDistances(
          coords,
          totalPlanar > 0 ? totalPlanar : null
        )
        points = coords.map((pt, idx) => {
          const dist = Number((dists[idx] || 0).toFixed(2))
          const name = formatChainage(dist, idx === coords.length - 1)
          const elevation = hasExplicitVertexZ(pt) ? Number(Number(pt[2]).toFixed(3)) : null
          return {
            id: idx,
            name,
            distance: dist,
            elevation,
            lng: pt[0],
            lat: pt[1],
            crossSectionPoints: Array.isArray(csMap[name]) ? csMap[name] : null,
          }
        })
      }
    }

    const anyZ = points.some((p) => p.elevation !== null && Number.isFinite(p.elevation))
    return {
      profilePoints: points,
      hasAnyLongitudinalZ: anyZ,
      crossSectionsByStation: csMap,
    }
  }, [geoJsonData, normalizedParams])

  const [selectedStationIndex, setSelectedStationIndex] = useState(0)
  const activePoint = profilePoints[selectedStationIndex] || profilePoints[0] || null

  const authenticCrossSectionData = useMemo(() => {
    if (!activePoint) return []
    const rawPts =
      activePoint.crossSectionPoints ||
      crossSectionsByStation?.[activePoint.name] ||
      null
    if (!Array.isArray(rawPts) || rawPts.length < 2) return []
    return rawPts
      .filter(
        (p) =>
          p &&
          p.x !== null &&
          p.x !== undefined &&
          Number.isFinite(Number(p.x)) &&
          p.elevation !== null &&
          p.elevation !== undefined &&
          Number.isFinite(Number(p.elevation))
      )
      .map((p) => ({
        x: Number(Number(p.x).toFixed(2)),
        elevation: Number(Number(p.elevation).toFixed(3)),
        pointName: p.pointName || null,
      }))
  }, [activePoint, crossSectionsByStation])

  if (!geoJsonData || profilePoints.length === 0 || !activePoint) {
    return (
      <div
        data-testid="profile-empty-state"
        className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[var(--background)] p-6 text-center"
      >
        <div className="w-14 h-14 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] flex items-center justify-center text-[var(--accent-ink)] shadow-xs">
          <ScanLine size={26} />
        </div>
        <p className="text-[15px] font-bold text-[var(--foreground)]">
          Chưa có dữ liệu
        </p>
        <p className="text-[13px] text-[var(--text-secondary)] max-w-md">
          Vui lòng nạp bản vẽ CAD (<code className="font-mono">.dxf</code>) hoặc tọa độ VN-2000 ở bảng bên trái và bấm{' '}
          <strong className="text-[var(--accent-ink)]">Phân Tích &amp; Dựng Tuyến</strong>.
        </p>
      </div>
    )
  }

  const activeHasZ = activePoint.elevation !== null && Number.isFinite(activePoint.elevation)
  const roadWidth = normalizedParams.roadWidth
  const slabThickness = normalizedParams.slabThicknessCentimeters
  const effSlabLength = normalizedParams.effectiveSlabLength
  const expJointSpacing = normalizedParams.expansionJointSpacingMeters

  return (
    <div
      data-testid="cross-section-profile-view"
      className="w-full h-full flex flex-col overflow-y-auto bg-[var(--background)] p-6 text-[var(--foreground)]"
    >
      {/* ── Header & Point/Station Selector ────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-4 border-b border-[var(--border)]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-subtle)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-ink)] shrink-0">
            <ScanLine size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-[16px] font-extrabold text-[var(--foreground)]">
                Mặt Cắt &amp; Hồ Sơ Kỹ Thuật Tuyến
              </h2>
              {hasAnyLongitudinalZ ? (
                <span
                  data-testid="profile-elevation-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border rg-badge-success whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Có cao độ tim tuyến (Z) có căn cứ</span>
                </span>
              ) : (
                <span
                  data-testid="profile-elevation-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border rg-badge-neutral whitespace-nowrap shrink-0"
                >
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>Bản vẽ 2D — Cao độ Z: Chưa có dữ liệu</span>
                </span>
              )}
            </div>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
              Chỉ hiển thị cao độ trắc dọc và mặt cắt ngang khi có dữ liệu thực tế từ bản vẽ hoặc tọa độ đầu vào (không dùng cao độ tham chiếu 0 m hay mặt cắt mẫu).
            </p>
          </div>
        </div>

        {/* Station / Vertex Select Dropdown */}
        <div className="flex items-center gap-2.5">
          <span className="text-[12px] font-bold text-[var(--text-secondary)]">
            Điểm lý trình:
          </span>
          <div className="relative">
            <select
              value={selectedStationIndex}
              onChange={(e) => setSelectedStationIndex(Number(e.target.value))}
              className="rg-field appearance-none text-[12.5px] font-mono font-bold py-2 pl-3.5 pr-9 cursor-pointer tabular-nums"
            >
              {profilePoints.map((s, idx) => (
                <option key={s.id ?? idx} value={idx}>
                  {s.name} (L = {s.distance}m) — Z:{' '}
                  {s.elevation !== null && Number.isFinite(s.elevation)
                    ? `${Number(s.elevation).toFixed(3)}m`
                    : 'Chưa có dữ liệu'}
                </option>
              ))}
            </select>
            <ChevronDown
              size={15}
              className="text-[var(--accent-ink)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
            />
          </div>
        </div>
      </div>

      {/* ── Verified Engineering Stat Cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5">
        <div
          data-testid="profile-stat-elevation"
          className="rg-holo-card p-3.5"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
              Cao độ tim tuyến (Z)
            </span>
            <Compass size={14} className="text-[var(--info)] shrink-0" />
          </div>
          {activeHasZ ? (
            <>
              <p className="text-[18px] font-extrabold font-mono tabular-nums text-[var(--info)]">
                {Number(activePoint.elevation).toFixed(3)}{' '}
                <span className="text-[12px] font-normal">m</span>
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Tại {activePoint.name} (L = {activePoint.distance}m)
              </p>
            </>
          ) : (
            <>
              <p className="text-[14.5px] font-semibold text-[var(--text-muted)] italic mt-1">
                Chưa có dữ liệu
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Điểm lý trình hiện tại không có Z
              </p>
            </>
          )}
        </div>

        <div
          data-testid="profile-stat-road-width"
          className="rg-holo-card p-3.5"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
              Bề rộng mặt đường (B)
            </span>
            <Ruler size={14} className="text-[var(--accent-ink)] shrink-0" />
          </div>
          {roadWidth != null ? (
            <>
              <p className="text-[18px] font-extrabold font-mono tabular-nums text-[var(--foreground)]">
                {roadWidth.toFixed(2)}{' '}
                <span className="text-[12px] font-semibold text-[var(--accent-ink)]">m</span>
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                {normalizedParams.laneCount != null && normalizedParams.slabWidth != null
                  ? `${normalizedParams.laneCount} dải × ${normalizedParams.slabWidth.toFixed(2)}m`
                  : 'Số dải tấm: Chưa có dữ liệu'}
              </p>
            </>
          ) : (
            <>
              <p className="text-[14.5px] font-semibold text-[var(--text-muted)] italic mt-1">
                Chưa có dữ liệu
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Chưa khai báo bề rộng mặt đường
              </p>
            </>
          )}
        </div>

        <div
          data-testid="profile-stat-slab-thickness"
          className="rg-holo-card p-3.5"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
              Chiều dày tấm BTXM
            </span>
            <Layers size={14} className="text-[var(--warning)] shrink-0" />
          </div>
          {slabThickness != null ? (
            <>
              <p className="text-[18px] font-extrabold font-mono tabular-nums text-[var(--foreground)]">
                {slabThickness}{' '}
                <span className="text-[12px] font-semibold text-[var(--warning)]">cm</span>
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                {normalizedParams.pavementDesign?.fields?.slabThicknessCentimeters?.provenanceLabel ||
                  'Theo hồ sơ thiết kế'}
              </p>
            </>
          ) : (
            <>
              <p className="text-[14.5px] font-semibold text-[var(--text-muted)] italic mt-1">
                Chưa có dữ liệu
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Chưa có thông số chiều dày BTXM
              </p>
            </>
          )}
        </div>

        <div
          data-testid="profile-stat-joint-spacing"
          className="rg-holo-card p-3.5"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
              Cự ly khe co / Khe giãn
            </span>
            <ArrowRightLeft size={14} className="text-[var(--success)] shrink-0" />
          </div>
          {effSlabLength != null || expJointSpacing != null ? (
            <>
              <p className="text-[14.5px] font-bold font-mono tabular-nums text-[var(--foreground)]">
                Khe co: {effSlabLength != null ? `${effSlabLength} m` : 'Chưa có dữ liệu'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5 font-mono tabular-nums">
                Khe giãn: {expJointSpacing != null ? `${expJointSpacing} m` : 'Chưa có dữ liệu'}
              </p>
            </>
          ) : (
            <>
              <p className="text-[14.5px] font-semibold text-[var(--text-muted)] italic mt-1">
                Chưa có dữ liệu
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Chưa có cự ly khe co / khe giãn
              </p>
            </>
          )}
        </div>
      </div>

      {/* ── Longitudinal Profile Section ── */}
      <div
        data-testid="longitudinal-profile-card"
        className="rg-holo-card p-5 mb-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Compass size={15} className="text-[var(--accent-ink)] shrink-0" />
            <h3 className="text-[14px] font-bold text-[var(--foreground)]">
              Trắc dọc Tim Tuyến ({profilePoints.length} điểm lý trình)
            </h3>
          </div>
          <span className="text-[12px] text-[var(--text-secondary)]">
            {hasAnyLongitudinalZ
              ? 'Hiển thị tại các đoạn có dữ liệu cao độ Z có căn cứ'
              : 'Chưa có dữ liệu'}
          </span>
        </div>

        {hasAnyLongitudinalZ ? (
          <div data-testid="longitudinal-profile-chart" style={{ height: '220px', width: '100%' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={profilePoints}
                onClick={(e) => {
                  if (e && e.activeTooltipIndex != null) {
                    setSelectedStationIndex(e.activeTooltipIndex)
                  }
                }}
                margin={{ top: 10, right: 30, left: 10, bottom: 10 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="name" stroke="var(--text-muted)" fontSize={11} />
                <YAxis
                  stroke="var(--text-muted)"
                  tickFormatter={(v) => `${Number(v).toFixed(2)}m`}
                  fontSize={11}
                  domain={['auto', 'auto']}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const d = payload[0].payload
                      return (
                        <div className="rounded-lg bg-[var(--surface-raised)] border border-[var(--border)] px-3 py-2 shadow-lg text-[12px]">
                          <p className="text-[var(--accent-ink)] font-bold">{d.name}</p>
                          <p className="text-[var(--foreground)]">Lý trình: {d.distance}m</p>
                          <p className="text-[var(--info)] font-mono">
                            Cao độ Z:{' '}
                            {d.elevation !== null && Number.isFinite(d.elevation)
                              ? `${Number(d.elevation).toFixed(3)} m`
                              : 'Chưa có dữ liệu'}
                          </p>
                        </div>
                      )
                    }
                    return null
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="elevation"
                  connectNulls={false}
                  stroke="#f97316"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#f97316', stroke: 'var(--surface-raised)' }}
                  activeDot={{ r: 6, fill: '#ea580c', stroke: '#fff' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div
            data-testid="longitudinal-profile-empty"
            className="py-10 px-4 rounded-xl bg-[var(--surface-subtle)] border border-dashed border-[var(--border)] text-center space-y-1"
          >
            <div className="text-[14px] font-bold text-[var(--foreground)]">
              Chưa có dữ liệu
            </div>
            <div className="text-[12px] text-[var(--text-muted)]">
              Tim tuyến hiện tại chỉ có tọa độ phẳng 2D (X, Y), chưa có cao độ Z có căn cứ để dựng trắc dọc.
            </div>
          </div>
        )}
      </div>

      {/* ── Cross-Section Section ── */}
      <div
        data-testid="cross-section-card"
        className="rg-holo-card p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <ArrowRightLeft size={15} className="text-[var(--accent-ink)] shrink-0" />
            <h3 className="text-[14px] font-bold text-[var(--foreground)]">
              Mặt cắt ngang tại {activePoint.name} (Lý trình: {activePoint.distance}m)
            </h3>
          </div>
          <span className="text-[12px] text-[var(--text-secondary)]">
            {authenticCrossSectionData.length >= 2
              ? `${authenticCrossSectionData.length} điểm mặt cắt ngang thực tế`
              : 'Chưa có dữ liệu'}
          </span>
        </div>

        {authenticCrossSectionData.length >= 2 ? (
          <div data-testid="cross-section-chart" style={{ height: '270px', width: '100%' }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={authenticCrossSectionData}
                margin={{ top: 20, right: 30, left: 10, bottom: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis
                  dataKey="x"
                  stroke="var(--text-muted)"
                  tickFormatter={(v) => `${v}m`}
                  fontSize={11.5}
                />
                <YAxis
                  stroke="var(--text-muted)"
                  domain={['auto', 'auto']}
                  tickFormatter={(v) => `${Number(v).toFixed(2)}m`}
                  fontSize={11.5}
                />
                <Tooltip content={<CustomCrossSectionTooltip />} />
                <ReferenceLine x={0} stroke="#f97316" strokeDasharray="4 4" strokeWidth={1.5} />
                <Area
                  type="monotone"
                  dataKey="elevation"
                  stroke="#f97316"
                  strokeWidth={2.5}
                  fill="#f97316"
                  fillOpacity={0.18}
                  name="Cao độ mặt cắt ngang"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div
            data-testid="cross-section-empty"
            className="py-10 px-4 rounded-xl bg-[var(--surface-subtle)] border border-dashed border-[var(--border)] text-center space-y-1"
          >
            <div className="text-[14px] font-bold text-[var(--foreground)]">
              Chưa có dữ liệu
            </div>
            <div className="text-[12px] text-[var(--text-muted)]">
              Chưa có dữ liệu điểm mặt cắt ngang tương ứng tại {activePoint.name}. Hệ thống không tự dựng mặt cắt ngang giả định.
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
