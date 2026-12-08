import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import axios from 'axios'
import { API_BASE } from '../config'
import toast from 'react-hot-toast'
import {
  FileCode2,
  Sliders,
  Loader2,
  X,
  Compass,
  Upload,
  CheckCircle2,
  Sparkles,
  ChevronLeft,
  PanelLeftClose,
  Navigation,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react'
import CrsPresetSelect from './CrsPresetSelect'
import CandidateLayerSelect from './CandidateLayerSelect'
import {
  loadProjectProfiles,
  saveProjectProfiles,
  getActiveProjectId,
  saveActiveProjectId,
  resolveParameterFieldState,
  computeEffectiveParams,
  SECTION_3_SPECS,
} from '../utils/projectProfiles'
import {
  DEFAULT_VN2000_PRESET_ID,
  VN2000_SURVEY_PRIORITY_GUIDANCE,
  SECTION_3_FIELD_SPECS,
  resolveVn2000Preset,
  convertRoadResponseToGeoJson,
  enrichGeoJsonWithEngineeringFeatures,
  normalizeRoadParams,
  buildAnalyticsFromRoadResponse,
  shouldFallbackToParseDxf,
  extractBtxmDesignParamsFromDxfText,
  extractRoadGeometryParamsFromDxfText,
} from '../utils/roadEngineeringBuilder'
import {
  parseWgs84CoordinateText,
  parseAndValidateWgs84GeoJson,
  buildStudioGeoJsonFromWgs84Import,
} from '../utils/crsTransformEngine'

export default function Sidebar({
  onDataLoaded,
  onAnalyticsLoaded,
  geoJsonData,
  analyticsData,
  onCadFileChange,
  completedSegments = [],
  roadParams,
  setRoadParams,
  cadFile,
  collapsed,
  setCollapsed,
  onCustomFeaturesChange,
  onInspectorBridgeChange,
  onSwitchTab,
  onCrsStaleChange,
  onAppliedCrsConfigChange,
  onCrsLifecycleChange,
}) {
  const [inputMode, setInputMode] = useState('cad') // 'cad' | 'coords'
  const [lastAnalyzedSource, setLastAnalyzedSource] = useState('cad') // 'cad' | 'coords'
  const [file, setFile] = useState(cadFile || null)
  const [loading, setLoading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [cadLayerStats, setCadLayerStats] = useState([])
  const [visibleLayers, setVisibleLayers] = useState({})
  const [layerGeometries, setLayerGeometries] = useState({})
  const [loadingLayers, setLoadingLayers] = useState({})
  const [activeCenterlineLayer, setActiveCenterlineLayer] = useState(null)
  const [coordsText, setCoordsText] = useState('')
  const [axisAmbiguityAlert, setAxisAmbiguityAlert] = useState(null)
  const activeRequestIdRef = useRef(0)
  const abortControllerRef = useRef(null)
  const btxmScanSeqRef = useRef(0)
  const dirtyFieldsForCurrentScanRef = useRef(new Set())
  const [scanningDxf, setScanningDxf] = useState(false)
  const scanningDxfRef = useRef(false)
  const [wgs84SubMode, setWgs84SubMode] = useState('geojson') // 'geojson' | 'coords'
  const [wgs84Text, setWgs84Text] = useState('')
  const [wgs84FileName, setWgs84FileName] = useState('')
  const [wgs84AxisOrder, setWgs84AxisOrder] = useState('LON_LAT')
  const [selectedWgs84CandidateId, setSelectedWgs84CandidateId] = useState('')
  const fileInputRef = useRef(null)
  const geoJsonFileInputRef = useRef(null)

  useEffect(() => {
    if (cadFile && cadFile !== file) {
      setFile(cadFile)
    }
  }, [cadFile, file])

  const segmentLength = roadParams?.segmentLength ?? ''
  const roadWidth = roadParams?.roadWidth ?? ''
  const slabLength = roadParams?.slabLength ?? ''
  const laneCount = roadParams?.laneCount ?? ''
  const slabThicknessCentimeters = roadParams?.slabThicknessCentimeters ?? ''
  const contractionJointSpacingMeters = roadParams?.contractionJointSpacingMeters ?? ''
  const expansionJointSpacingMeters = roadParams?.expansionJointSpacingMeters ?? ''
  const expansionJointGapMillimeters = roadParams?.expansionJointGapMillimeters ?? ''
  const dxfBtxmExtraction = roadParams?.dxfBtxmExtraction ?? null

  // VN-2000 Geodetic CRS state (supports reference presets + custom CM + 3°/6° zone + explicit axis order)
  const [selectedPresetId, setSelectedPresetId] = useState(DEFAULT_VN2000_PRESET_ID)
  const [selectedCm, setSelectedCm] = useState('105.75')
  const [scaleFactor, setScaleFactor] = useState('0.9999')
  const [axisOrder, setAxisOrder] = useState('AUTO')
  const [candidateLayers, setCandidateLayers] = useState([])
  const [appliedCrsConfig, setAppliedCrsConfig] = useState(null)

  const isCrsStale = useMemo(() => {
    if (!appliedCrsConfig) return false
    if (selectedPresetId === 'unconfigured') return true
    const curCm = parseFloat(selectedCm)
    const appCm = parseFloat(appliedCrsConfig.cm)
    const curK0 = parseFloat(scaleFactor)
    const appK0 = parseFloat(appliedCrsConfig.k0)
    const cmChanged = !Number.isFinite(curCm) || !Number.isFinite(appCm) || Math.abs(curCm - appCm) > 1e-4
    const k0Changed = !Number.isFinite(curK0) || !Number.isFinite(appK0) || Math.abs(curK0 - appK0) > 1e-4
    const axisChanged = Boolean(appliedCrsConfig.axisOrder && axisOrder !== appliedCrsConfig.axisOrder)
    return cmChanged || k0Changed || axisChanged
  }, [appliedCrsConfig, selectedPresetId, selectedCm, scaleFactor, axisOrder])

  const crsLifecycleState = useMemo(() => {
    if (loading) return 'ANALYZING'
    if (selectedPresetId === 'unconfigured' || !selectedCm || selectedCm.toString().trim() === '') {
      return 'UNCONFIGURED'
    }
    const cmNum = parseFloat(selectedCm)
    const k0Num = parseFloat(scaleFactor)
    if (!Number.isFinite(cmNum) || cmNum < 100 || cmNum > 112 || !Number.isFinite(k0Num) || k0Num <= 0) {
      return 'INVALID_CONFIG'
    }
    if (isCrsStale) return 'STALE'
    return 'VALID_APPLIED'
  }, [loading, selectedPresetId, selectedCm, scaleFactor, isCrsStale])

  useEffect(() => {
    if (onCrsLifecycleChange) {
      onCrsLifecycleChange(crsLifecycleState)
    }
  }, [crsLifecycleState, onCrsLifecycleChange])

  useEffect(() => {
    if (onCrsStaleChange) {
      onCrsStaleChange(isCrsStale)
    }
  }, [isCrsStale, onCrsStaleChange])

  const abortActiveRequest = useCallback(() => {
    activeRequestIdRef.current++
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
  }, [])

  const handleSwitchInputMode = useCallback(
    (mode) => {
      if (mode === inputMode) return
      abortActiveRequest()
      setLoading(false)
      setInputMode(mode)
    },
    [inputMode, abortActiveRequest]
  )

  const handleCrsParamChange = useCallback(() => {
    if (loading) {
      abortActiveRequest()
      setLoading(false)
    }
  }, [loading, abortActiveRequest])

  const handlePresetChange = (presetId) => {
    handleCrsParamChange()
    if (presetId === 'unconfigured') {
      setSelectedPresetId('unconfigured')
      setSelectedCm('')
      return
    }
    if (presetId === 'custom') {
      setSelectedPresetId('custom')
      return
    }
    const found = resolveVn2000Preset(presetId)
    if (found) {
      setSelectedPresetId(found.id)
      const parsedCm = parseFloat(found.cm)
      if (Number.isFinite(parsedCm)) {
        setSelectedCm(parsedCm.toFixed(2))
      }
      const parsedK0 = parseFloat(found.k0 ?? found.scaleFactor ?? 0.9999)
      if (Number.isFinite(parsedK0)) {
        setScaleFactor(parsedK0.toFixed(4))
      }
    } else {
      setSelectedPresetId(presetId)
    }
  }

  const dxfGeometryExtraction = roadParams?.dxfGeometryExtraction ?? null

  // Project Parameter Profiles state
  const [projectProfiles, setProjectProfiles] = useState(() => loadProjectProfiles())
  const [activeProjectId, setActiveProjectId] = useState(() => getActiveProjectId())
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false)
  const [showAdvancedCrs, setShowAdvancedCrs] = useState(false)

  const activeProject = useMemo(() => {
    if (!activeProjectId) return null
    return projectProfiles.find((p) => p.id === activeProjectId) || null
  }, [projectProfiles, activeProjectId])

  const projectProfilesRef = useRef(projectProfiles)
  projectProfilesRef.current = projectProfiles
  const activeProjectIdRef = useRef(activeProjectId)
  activeProjectIdRef.current = activeProjectId

  const updateParam = (key, val) => {
    dirtyFieldsForCurrentScanRef.current.add(key)
    if (setRoadParams) {
      setRoadParams((prev) => ({ ...prev, [key]: val }))
    }
  }

  const reapplyParamsForProject = (project) => {
    const dirtySet = new Set(dirtyFieldsForCurrentScanRef.current || [])
    setRoadParams((prev) => ({
      ...prev,
      ...computeEffectiveParams({
        prev,
        dirtySet,
        btxmExtraction: prev.dxfBtxmExtraction,
        geomExtraction: prev.dxfGeometryExtraction,
        project,
      }),
    }))
  }

  const handleSelectProject = (newProjectId) => {
    setActiveProjectId(newProjectId)
    saveActiveProjectId(newProjectId)
    const newProj = newProjectId
      ? projectProfiles.find((p) => p.id === newProjectId) || null
      : null
    reapplyParamsForProject(newProj)
    if (newProj) {
      toast.success(`Đã áp dụng bộ thông số dự án: ${newProj.name}`)
    }
  }

  const handleSaveProfiles = (updatedProfiles) => {
    setProjectProfiles(updatedProfiles)
    saveProjectProfiles(updatedProfiles)
    // Saving/confirming/un-confirming the selected profile re-applies the same rule immediately.
    const selected = activeProjectIdRef.current
      ? updatedProfiles.find((p) => p.id === activeProjectIdRef.current) || null
      : null
    reapplyParamsForProject(selected)
    toast.success('Đã lưu bộ thông số dự án.')
  }

  const scanCadFileForBtxmParams = useCallback(
    async (selectedFile) => {
      const scanId = ++btxmScanSeqRef.current
      dirtyFieldsForCurrentScanRef.current = new Set()
      if (!setRoadParams) return

      // Same rule for every path: resolve the selected project at completion time.
      const applyRule = (btxmExtraction, geomExtraction) => {
        const proj = activeProjectIdRef.current
          ? projectProfilesRef.current.find((p) => p.id === activeProjectIdRef.current) || null
          : null
        const dirtySet = new Set(dirtyFieldsForCurrentScanRef.current)
        setRoadParams((prev) => ({
          ...prev,
          ...computeEffectiveParams({ prev, dirtySet, btxmExtraction, geomExtraction, project: proj }),
          dxfBtxmExtraction: btxmExtraction,
          dxfGeometryExtraction: geomExtraction,
        }))
      }

      // Immediately clear previous file's manual edits and DXF extractions before scanning the new file.
      applyRule(null, null)

      if (!selectedFile) {
        scanningDxfRef.current = false
        setScanningDxf(false)
        return
      }

      const lowerName = String(selectedFile.name || '').toLowerCase()
      if (!lowerName.endsWith('.dxf')) {
        scanningDxfRef.current = false
        setScanningDxf(false)
        return
      }

      scanningDxfRef.current = true
      setScanningDxf(true)
      try {
        const dxfText = await selectedFile.text()
        if (
          typeof window !== 'undefined' &&
          Number(window.__RG_TEST_SCAN_DELAY_MS) > 0
        ) {
          await new Promise((r) =>
            setTimeout(r, Number(window.__RG_TEST_SCAN_DELAY_MS))
          )
        }
        if (btxmScanSeqRef.current !== scanId) return

        const btxmExtraction = extractBtxmDesignParamsFromDxfText(
          dxfText,
          selectedFile.name
        )
        const geomExtraction = extractRoadGeometryParamsFromDxfText(
          dxfText,
          selectedFile.name
        )
        if (btxmScanSeqRef.current !== scanId) return
        applyRule(btxmExtraction, geomExtraction)
      } catch {
        if (btxmScanSeqRef.current !== scanId) return
        applyRule(null, null)
      } finally {
        if (btxmScanSeqRef.current === scanId) {
          scanningDxfRef.current = false
          setScanningDxf(false)
        }
      }
    },
    [setRoadParams, setSelectedCm]
  )

  const handleRemoveFile = () => {
    abortActiveRequest()
    btxmScanSeqRef.current++
    scanningDxfRef.current = false
    setScanningDxf(false)
    dirtyFieldsForCurrentScanRef.current = new Set()
    setLoading(false)
    setFile(null)
    setVisibleLayers({})
    setLayerGeometries({})
    setLoadingLayers({})
    setActiveCenterlineLayer(null)
    setCandidateLayers([])
    setAppliedCrsConfig(null)
    if (onAppliedCrsConfigChange) onAppliedCrsConfigChange(null)
    setCadLayerStats([])
    if (onCustomFeaturesChange) onCustomFeaturesChange([])
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (onCadFileChange) onCadFileChange(null)
    if (setRoadParams) {
      const proj = activeProjectIdRef.current
        ? projectProfilesRef.current.find((p) => p.id === activeProjectIdRef.current) || null
        : null
      setRoadParams((prev) => ({
        ...prev,
        ...computeEffectiveParams({
          prev,
          dirtySet: new Set(),
          btxmExtraction: null,
          geomExtraction: null,
          project: proj,
        }),
        dxfBtxmExtraction: null,
        dxfGeometryExtraction: null,
      }))
    }
  }

  const handleDragOver = useCallback((e) => {
    e.preventDefault()
    setDragging(true)
  }, [])
  const handleDragLeave = useCallback(() => setDragging(false), [])
  const handleDrop = useCallback(
    (e) => {
      e.preventDefault()
      setDragging(false)
      const dropped = e.dataTransfer.files[0]
      const name = dropped?.name.toLowerCase()
      if (name && (name.endsWith('.dxf') || name.endsWith('.dwg'))) {
        abortActiveRequest()
        setLoading(false)
        setFile(dropped)
        setInputMode('cad')
        setCandidateLayers([])
        setAppliedCrsConfig(null)
        if (onAppliedCrsConfigChange) onAppliedCrsConfigChange(null)
        if (onCadFileChange) onCadFileChange(dropped)
        scanCadFileForBtxmParams(dropped)
      } else {
        toast.error('Chỉ hỗ trợ file CAD (.dxf, .dwg).')
      }
    },
    [onCadFileChange, abortActiveRequest, onAppliedCrsConfigChange, scanCadFileForBtxmParams]
  )

  const handleFileChange = (e) => {
    const selected = e.target.files[0]
    if (selected) {
      abortActiveRequest()
      setLoading(false)
      setFile(selected)
      setInputMode('cad')
      setCandidateLayers([])
      setAppliedCrsConfig(null)
      if (onAppliedCrsConfigChange) onAppliedCrsConfigChange(null)
      if (onCadFileChange) onCadFileChange(selected)
      scanCadFileForBtxmParams(selected)
    }
  }

  const handleSubmit = useCallback(
    async (overrideLayerName = null) => {
      if (!file) {
        toast.error('Vui lòng chọn file CAD (.dxf/.dwg) trước.')
        return
      }
      if (scanningDxfRef.current) {
        toast.error('Đang quét thông số DXF mới, vui lòng đợi hoàn tất rồi bấm Dựng tuyến.')
        return
      }
      const targetLayer =
        typeof overrideLayerName === 'string'
          ? overrideLayerName
          : activeCenterlineLayer
      const normParams = normalizeRoadParams({
        segmentLength,
        roadWidth,
        slabLength,
        laneCount,
        slabThicknessCentimeters,
        contractionJointSpacingMeters,
        expansionJointSpacingMeters,
        expansionJointGapMillimeters,
        dxfBtxmExtraction,
      })
      if (normParams.pavementDesign && !normParams.pavementDesign.valid) {
        toast.error(normParams.pavementDesign.errors[0])
        return
      }
      const exactRoadWidth = normParams.roadWidth
      if (selectedPresetId === 'unconfigured' || !selectedCm || isNaN(parseFloat(selectedCm))) {
        toast.error('Vui lòng chọn hệ quy chiếu VN-2000 hoặc kinh tuyến trục L₀ trước khi phân tích.')
        return
      }
      const cmVal = parseFloat(selectedCm)
      if (cmVal < 100 || cmVal > 112) {
        toast.error('Kinh tuyến trục L₀ không hợp lệ (phải từ 100° đến 112°).')
        return
      }
      const k0Num = parseFloat(scaleFactor)
      if (!Number.isFinite(k0Num) || k0Num <= 0.9 || k0Num > 1.1) {
        toast.error('Hệ số co giãn múi chiếu k₀ không hợp lệ (cần nằm trong khoảng 0.9000 đến 1.1000).')
        return
      }
      const k0Val = k0Num

      const currentReqId = ++activeRequestIdRef.current
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
      const controller = new AbortController()
      abortControllerRef.current = controller

      setLoading(true)
      const tid = toast.loading(
        targetLayer
          ? `Đang dựng lại tuyến theo layer tim [${targetLayer}]…`
          : 'Đang bóc tách tim tuyến chính & chuyển đổi tọa độ VN-2000…'
      )
      try {
        const roadFd = new FormData()
        roadFd.append('File', file)
        roadFd.append('RoadWidth', exactRoadWidth != null ? exactRoadWidth.toString() : '0')
        roadFd.append('CentralMeridian', cmVal.toString())
        roadFd.append('ScaleFactor', k0Val.toString())
        roadFd.append('AxisOrder', axisOrder)
        if (targetLayer) {
          roadFd.append('CenterlineLayerName', targetLayer)
        }

        const tStart =
          typeof performance !== 'undefined' ? performance.now() : Date.now()
        let roadRes = null
        let roadErr = null
        try {
          roadRes = await axios.post(`${API_BASE}/api/cad/parse-road`, roadFd, {
            headers: { 'Content-Type': 'multipart/form-data' },
            signal: controller.signal,
          })
        } catch (err) {
          roadErr = err
        }

        const isStaleAfterRoad = currentReqId !== activeRequestIdRef.current
        const isCanceledAfterRoad =
          controller.signal.aborted ||
          axios.isCancel?.(roadErr) ||
          roadErr?.name === 'CanceledError' ||
          roadErr?.code === 'ERR_CANCELED'

        if (isStaleAfterRoad || isCanceledAfterRoad) {
          if (isStaleAfterRoad) {
            toast.dismiss(tid)
          }
          return
        }

        let loadedSomething = false
        const roadData = roadRes?.data ?? null

        if (roadData?.success) {
          const elapsedRoadMs = Math.max(
            1,
            Math.round(
              (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
                tStart
            )
          )
          if (Array.isArray(roadData.layerStats)) {
            setCadLayerStats(roadData.layerStats)
          }
          if (Array.isArray(roadData.candidateLayers) && roadData.candidateLayers.length > 0) {
            setCandidateLayers(roadData.candidateLayers)
          }
          if (roadData.centerlineLayerName && !targetLayer) {
            setActiveCenterlineLayer(roadData.centerlineLayerName)
          }
          if (roadData.isGeoreferenced === false) {
            toast(
              roadData.notice ||
                'Bản vẽ sử dụng hệ tọa độ cục bộ (Local CAD). Đã chuyển sang chế độ CAD 2D để xem hình học.',
              { icon: 'ℹ️', duration: 4000 }
            )
            if (onSwitchTab) onSwitchTab('cad')
          }
          const crsChangedSinceLastApply =
            appliedCrsConfig &&
            (Math.abs(Number(appliedCrsConfig.cm) - cmVal) > 1e-4 ||
              Math.abs(Number(appliedCrsConfig.k0) - k0Val) > 1e-4 ||
              appliedCrsConfig.axisOrder !== axisOrder)
          if (crsChangedSinceLastApply) {
            setLayerGeometries({})
            setVisibleLayers({})
            if (onCustomFeaturesChange) onCustomFeaturesChange([])
          }
          const applied = { cm: cmVal, k0: k0Val, axisOrder, source: 'cad' }
          setAppliedCrsConfig(applied)
          if (onAppliedCrsConfigChange) onAppliedCrsConfigChange(applied)

          const geojson = convertRoadResponseToGeoJson(roadData, normParams)
          if (geojson && onDataLoaded) {
            onDataLoaded(geojson)
            setLastAnalyzedSource('cad')
            loadedSomething = true
          }
          if (onAnalyticsLoaded) {
            onAnalyticsLoaded(
              buildAnalyticsFromRoadResponse(
                roadData,
                normParams,
                geojson,
                elapsedRoadMs
              )
            )
          }
        } else {
          const errBody = roadErr?.response?.data ?? roadData ?? null
          if (
            errBody?.error === 'AmbiguousAxisOrder' ||
            errBody?.requiresAxisConfirmation
          ) {
            setAxisAmbiguityAlert(
              errBody.detail ||
                'Tọa độ nằm trong vùng giao thoa X/Y. Vui lòng chọn rõ thứ tự trục.'
            )
            toast.error('Cần xác nhận quy ước trục tọa độ X/Y!', { id: tid })
            return
          }

          let parseFallbackErr = null
          if (
            shouldFallbackToParseDxf({
              roadData,
              roadError: roadErr,
              isCanceled: controller.signal.aborted,
              isStale: currentReqId !== activeRequestIdRef.current,
            })
          ) {
            const parseFd = new FormData()
            parseFd.append('file', file)
            parseFd.append('targetSrid', '4326')
            parseFd.append('tessellationSegments', '72')
            parseFd.append('centralMeridian', cmVal.toString())
            parseFd.append('scaleFactor', k0Val.toString())
            parseFd.append('axisOrder', axisOrder)
            if (normParams.segmentLength != null) {
              parseFd.append('SegmentLength', normParams.segmentLength.toString())
            }
            if (exactRoadWidth != null) {
              parseFd.append('RoadWidth', exactRoadWidth.toString())
            }
            if (normParams.effectiveSlabLength != null) {
              parseFd.append('SlabLength', normParams.effectiveSlabLength.toString())
            }
            if (targetLayer) {
              parseFd.append('centerlineLayerName', targetLayer)
            }

            try {
              const parseRes = await axios.post(
                `${API_BASE}/api/cad/parse-dxf`,
                parseFd,
                {
                  headers: { 'Content-Type': 'multipart/form-data' },
                  signal: controller.signal,
                }
              )
              if (
                currentReqId !== activeRequestIdRef.current ||
                controller.signal.aborted
              ) {
                if (currentReqId !== activeRequestIdRef.current) {
                  toast.dismiss(tid)
                }
                return
              }

              const pData = parseRes?.data
              const analytics = pData?.analytics ?? null
              const featureCollection = pData?.featureCollection ?? pData
              if (analytics && onAnalyticsLoaded) {
                onAnalyticsLoaded({
                  ...analytics,
                  slabThicknessCentimeters: normParams.slabThicknessCentimeters,
                  contractionJointSpacingMeters: normParams.contractionJointSpacingMeters,
                  expansionJointSpacingMeters: normParams.expansionJointSpacingMeters,
                  expansionJointGapMillimeters: normParams.expansionJointGapMillimeters,
                  pavementDesign: normParams.pavementDesign,
                })
              }
              if (featureCollection && onDataLoaded) {
                onDataLoaded(featureCollection)
                setLastAnalyzedSource('cad')
                loadedSomething = true
              }
            } catch (pErr) {
              if (
                currentReqId !== activeRequestIdRef.current ||
                controller.signal.aborted ||
                axios.isCancel?.(pErr) ||
                pErr?.name === 'CanceledError'
              ) {
                if (currentReqId !== activeRequestIdRef.current) {
                  toast.dismiss(tid)
                }
                return
              }
              parseFallbackErr = pErr
            }
          }

          if (!loadedSomething) {
            const primaryErr = parseFallbackErr || roadErr
            const msg =
              primaryErr?.response?.data?.detail ||
              primaryErr?.response?.data?.message ||
              primaryErr?.message ||
              roadData?.detail ||
              'Không thể xử lý bản vẽ CAD'
            toast.error(`Lỗi: ${msg}`, { id: tid })
            return
          }
        }

        if (loadedSomething) {
          toast.success('Bóc tách và dựng tuyến đường thành công!', { id: tid })
        }
      } catch (err) {
        if (currentReqId !== activeRequestIdRef.current || axios.isCancel?.(err) || err?.name === 'CanceledError') {
          return
        }
        const msg =
          err?.response?.data?.detail ||
          err?.response?.data?.message ||
          err?.message ||
          'Lỗi kết nối máy chủ'
        toast.error(`Lỗi: ${msg}`, { id: tid })
      } finally {
        if (currentReqId === activeRequestIdRef.current) {
          setLoading(false)
        }
      }
    },
    [
      file,
      activeCenterlineLayer,
      segmentLength,
      roadWidth,
      slabLength,
      laneCount,
      slabThicknessCentimeters,
      contractionJointSpacingMeters,
      expansionJointSpacingMeters,
      expansionJointGapMillimeters,
      dxfBtxmExtraction,
      selectedPresetId,
      selectedCm,
      scaleFactor,
      axisOrder,
      appliedCrsConfig,
      onDataLoaded,
      onAnalyticsLoaded,
      onAppliedCrsConfigChange,
      onCustomFeaturesChange,
      onSwitchTab,
    ]
  )

  const handleSubmitCoords = useCallback(
    async (overrideAxisOrder = null) => {
      if (!coordsText.trim()) {
        toast.error('Vui lòng nhập danh sách tọa độ VN-2000.')
        return
      }
      const effectiveAxisOrder =
        typeof overrideAxisOrder === 'string' ? overrideAxisOrder : axisOrder
      if (typeof overrideAxisOrder === 'string') {
        setAxisOrder(overrideAxisOrder)
      }
      setAxisAmbiguityAlert(null)

      const normParams = normalizeRoadParams({
        segmentLength,
        roadWidth,
        slabLength,
        laneCount,
        slabThicknessCentimeters,
        contractionJointSpacingMeters,
        expansionJointSpacingMeters,
        expansionJointGapMillimeters,
        dxfBtxmExtraction,
      })
      if (normParams.pavementDesign && !normParams.pavementDesign.valid) {
        toast.error(normParams.pavementDesign.errors[0])
        return
      }
      const exactRoadWidth = normParams.roadWidth
      if (selectedPresetId === 'unconfigured' || !selectedCm || isNaN(parseFloat(selectedCm))) {
        toast.error('Vui lòng chọn hệ quy chiếu VN-2000 hoặc kinh tuyến trục L₀ trước khi phân tích.')
        return
      }
      const cmVal = parseFloat(selectedCm)
      if (cmVal < 100 || cmVal > 112) {
        toast.error('Kinh tuyến trục L₀ không hợp lệ (phải từ 100° đến 112°).')
        return
      }
      const k0Num = parseFloat(scaleFactor)
      if (!Number.isFinite(k0Num) || k0Num <= 0.9 || k0Num > 1.1) {
        toast.error('Hệ số co giãn múi chiếu k₀ không hợp lệ (cần nằm trong khoảng 0.9000 đến 1.1000).')
        return
      }
      const k0Val = k0Num

      const currentReqId = ++activeRequestIdRef.current
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
      const controller = new AbortController()
      abortControllerRef.current = controller

      setLoading(true)
      const tid = toast.loading('Đang dựng tuyến từ tọa độ VN-2000…')
      try {
        const res = await axios.post(`${API_BASE}/api/cad/parse-coords`, {
          coordinates: coordsText,
          roadWidth: exactRoadWidth != null ? exactRoadWidth : 0,
          centralMeridian: cmVal,
          scaleFactor: k0Val,
          axisOrder: effectiveAxisOrder,
        }, {
          signal: controller.signal,
        })

        if (currentReqId !== activeRequestIdRef.current) {
          toast.dismiss(tid)
          return
        }
        const roadData = res.data
        if (!roadData?.success) {
          throw new Error(roadData?.detail || 'Không thể dựng tuyến từ tọa độ')
        }

        setCadLayerStats([])
        setLastAnalyzedSource('coords')
        const applied = { cm: cmVal, k0: k0Val, axisOrder: effectiveAxisOrder, source: 'coords' }
        setAppliedCrsConfig(applied)
        if (onAppliedCrsConfigChange) onAppliedCrsConfigChange(applied)

        const geojson = convertRoadResponseToGeoJson(roadData, normParams)
        if (geojson && onDataLoaded) onDataLoaded(geojson)

        if (onAnalyticsLoaded) {
          onAnalyticsLoaded(
            buildAnalyticsFromRoadResponse(roadData, normParams, geojson)
          )
        }
        toast.success(
          `Đã dựng tuyến ${roadData.totalLengthMeters} m từ ${roadData.centerline?.length ?? 0} điểm tọa độ`,
          { id: tid }
        )
      } catch (err) {
        if (currentReqId !== activeRequestIdRef.current || axios.isCancel?.(err) || err?.name === 'CanceledError') {
          return
        }
        const errData = err?.response?.data
        if (
          errData?.error === 'AmbiguousAxisOrder' ||
          errData?.requiresAxisConfirmation
        ) {
          setAxisAmbiguityAlert(
            errData.detail ||
              'Tọa độ nằm trong vùng giao thoa X/Y. Vui lòng chọn rõ thứ tự trục.'
          )
          toast.error('Cần xác nhận quy ước trục tọa độ X/Y!', { id: tid })
        } else {
          const msg = errData?.detail || err?.message || 'Lỗi kết nối máy chủ'
          toast.error(`Lỗi: ${msg}`, { id: tid })
        }
      } finally {
        if (currentReqId === activeRequestIdRef.current) {
          setLoading(false)
        }
      }
    },
    [
      coordsText,
      axisOrder,
      segmentLength,
      roadWidth,
      slabLength,
      laneCount,
      slabThicknessCentimeters,
      contractionJointSpacingMeters,
      expansionJointSpacingMeters,
      expansionJointGapMillimeters,
      dxfBtxmExtraction,
      selectedPresetId,
      selectedCm,
      scaleFactor,
      onDataLoaded,
      onAnalyticsLoaded,
      onAppliedCrsConfigChange,
    ]
  )

  const wgs84ImportInspection = useMemo(() => {
    if (!wgs84Text.trim()) return null
    if (wgs84SubMode === 'geojson') {
      return parseAndValidateWgs84GeoJson(wgs84Text)
    }
    const parsed = parseWgs84CoordinateText(wgs84Text, wgs84AxisOrder)
    if (!parsed.valid) return parsed
    const syntheticFc = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            roadName: 'Tuyến nhập từ bảng tọa độ WGS-84',
          },
          geometry: {
            type: 'LineString',
            coordinates: parsed.points.map((p) => [p.lon, p.lat]),
          },
        },
      ],
    }
    return parseAndValidateWgs84GeoJson(syntheticFc)
  }, [wgs84Text, wgs84SubMode, wgs84AxisOrder])

  const singleGpsPointCandidate = useMemo(() => {
    if (!wgs84ImportInspection) return null
    if (wgs84SubMode === 'coords' && wgs84ImportInspection.errorCode === 'NotEnoughPoints') {
      const nums = wgs84Text.trim().match(/[+-]?\d+(?:\.\d+)?/g)
      if (!nums || nums.length < 2) return null
      const a = Number(nums[0])
      const b = Number(nums[1])
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null
      const lon = wgs84AxisOrder === 'LON_LAT' ? a : b
      const lat = wgs84AxisOrder === 'LON_LAT' ? b : a
      if (Math.abs(lon) > 180 || Math.abs(lat) > 90) return null
      return { lon, lat }
    }
    if (
      wgs84SubMode === 'geojson' &&
      wgs84ImportInspection.valid &&
      wgs84ImportInspection.summary?.lineStringCount === 0 &&
      wgs84ImportInspection.summary?.pointCount === 1
    ) {
      const pt = wgs84ImportInspection.featureCollection?.features?.find(
        (f) => f?.geometry?.type === 'Point' && Array.isArray(f.geometry.coordinates)
      )
      if (pt) {
        const lon = Number(pt.geometry.coordinates[0])
        const lat = Number(pt.geometry.coordinates[1])
        if (Number.isFinite(lon) && Number.isFinite(lat)) return { lon, lat }
      }
    }
    return null
  }, [wgs84ImportInspection, wgs84SubMode, wgs84Text, wgs84AxisOrder])

  const handleGeoJsonFileSelect = (e) => {
    const selected = e.target.files?.[0]
    if (!selected) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '')
      setWgs84FileName(selected.name)
      setWgs84SubMode('geojson')
      setWgs84Text(content)
      toast.success(`Đã nạp tệp ${selected.name}`)
    }
    reader.readAsText(selected, 'utf-8')
  }

  const handleSubmitWgs84 = useCallback(
    (overrideCandidateId = null) => {
      if (!wgs84Text.trim()) {
        toast.error('Vui lòng tải tệp GeoJSON hoặc nhập tọa độ WGS-84.')
        return
      }
      if (!wgs84ImportInspection || !wgs84ImportInspection.valid) {
        toast.error(
          wgs84ImportInspection?.error || 'Dữ liệu WGS-84 / GeoJSON không hợp lệ.'
        )
        return
      }
      const normParams = normalizeRoadParams({
        segmentLength,
        roadWidth,
        slabLength,
        laneCount,
        slabThicknessCentimeters,
        contractionJointSpacingMeters,
        expansionJointSpacingMeters,
        expansionJointGapMillimeters,
        dxfBtxmExtraction,
      })
      if (normParams.pavementDesign && !normParams.pavementDesign.valid) {
        toast.error(normParams.pavementDesign.errors[0])
        return
      }
      const crsConfigured =
        selectedPresetId !== 'unconfigured' &&
        Boolean(selectedCm) &&
        Number.isFinite(parseFloat(selectedCm))
      const crsConfig = crsConfigured
        ? {
            centralMeridian: parseFloat(selectedCm),
            scaleFactor: parseFloat(scaleFactor),
            axisOrder,
          }
        : null

      const candId =
        typeof overrideCandidateId === 'string' && overrideCandidateId
          ? overrideCandidateId
          : selectedWgs84CandidateId ||
            wgs84ImportInspection.lineStringCandidates?.[0]?.id ||
            null

      const built = buildStudioGeoJsonFromWgs84Import(
        wgs84ImportInspection,
        candId,
        normParams.roadWidth,
        crsConfig
      )
      if (!built) {
        toast.error('Không thể dựng dữ liệu không gian từ đầu vào WGS-84.')
        return
      }

      const enriched = enrichGeoJsonWithEngineeringFeatures(
        built.featureCollection,
        normParams,
        [],
        completedSegments
      )
      setCadLayerStats([])
      setLastAnalyzedSource('wgs84')
      if (onDataLoaded) {
        onDataLoaded(enriched.geoJson || built.featureCollection)
      }
      if (onAnalyticsLoaded) {
        onAnalyticsLoaded(enriched.analytics || built.analytics)
      }
      if (built.hasCenterline) {
        toast.success(
          `Đã dựng tuyến WGS-84 (${built.analytics.totalLengthMeters} m) thành công!`
        )
      } else {
        toast(
          'Đã hiển thị Polygon/Point WGS-84 lên bản đồ (Không có LineString làm tim tuyến).',
          { icon: 'ℹ️' }
        )
      }
    },
    [
      wgs84Text,
      wgs84ImportInspection,
      segmentLength,
      roadWidth,
      slabLength,
      laneCount,
      slabThicknessCentimeters,
      contractionJointSpacingMeters,
      expansionJointSpacingMeters,
      expansionJointGapMillimeters,
      dxfBtxmExtraction,
      selectedPresetId,
      selectedCm,
      scaleFactor,
      axisOrder,
      selectedWgs84CandidateId,
      completedSegments,
      onDataLoaded,
      onAnalyticsLoaded,
    ]
  )

  const handleToggleLayer = useCallback(
    async (layerName, category) => {
      if (!file) {
        toast.error('Vui lòng chọn file CAD trước.')
        return
      }
      const isCurrentlyVisible = !!visibleLayers[layerName]
      const nextVisible = {
        ...visibleLayers,
        [layerName]: !isCurrentlyVisible,
      }
      setVisibleLayers(nextVisible)

      let updatedGeometries = { ...layerGeometries }

      if (!isCurrentlyVisible && !updatedGeometries[layerName]) {
        setLoadingLayers((prev) => ({ ...prev, [layerName]: true }))
        try {
          const fd = new FormData()
          fd.append('file', file)
          fd.append('centerlineLayerName', layerName)
          fd.append('targetSrid', '4326')
          fd.append('tessellationSegments', '72')
          const effCm = appliedCrsConfig?.cm ?? selectedCm
          const effK0 = appliedCrsConfig?.k0 ?? scaleFactor
          const effAxis = appliedCrsConfig?.axisOrder ?? axisOrder
          if (effCm !== undefined && effCm !== '') {
            fd.append('centralMeridian', effCm.toString())
          }
          if (effK0 !== undefined && effK0 !== '') {
            fd.append('scaleFactor', effK0.toString())
          }
          if (effAxis) {
            fd.append('axisOrder', effAxis)
          }
          const res = await axios.post(`${API_BASE}/api/cad/parse-dxf`, fd)
          const raw = res.data?.featureCollection?.features || []
          const tagged = raw.map((f, fIdx) => ({
            ...f,
            id: `custom-cad-${layerName}-${fIdx}`,
            properties: {
              ...(f.properties || {}),
              isCustomCadLayer: true,
              layer: layerName,
              category: category || 'Other',
            },
          }))
          updatedGeometries[layerName] = tagged
          setLayerGeometries(updatedGeometries)
          toast.success(
            `Đã nạp ${tagged.length} đối tượng cho layer ${layerName}`
          )
        } catch (err) {
          console.error('Error fetching layer geometry:', err)
          toast.error(`Không thể tải hình học cho layer ${layerName}`)
          setVisibleLayers((prev) => ({ ...prev, [layerName]: false }))
          return
        } finally {
          setLoadingLayers((prev) => ({ ...prev, [layerName]: false }))
        }
      }

      const allActive = []
      Object.keys(nextVisible).forEach((lyr) => {
        if (nextVisible[lyr] && updatedGeometries[lyr]) {
          allActive.push(...updatedGeometries[lyr])
        }
      })
      if (onCustomFeaturesChange) {
        onCustomFeaturesChange(allActive)
      }
    },
    [
      file,
      visibleLayers,
      layerGeometries,
      appliedCrsConfig,
      selectedCm,
      scaleFactor,
      axisOrder,
      onCustomFeaturesChange,
    ]
  )

  const handleToggleAllCadLayers = useCallback(
    (visible) => {
      if (!visible) {
        setVisibleLayers({})
        if (onCustomFeaturesChange) {
          onCustomFeaturesChange([])
        }
        toast('Đã ẩn toàn bộ các layer CAD bổ sung.')
      } else {
        toast('Hãy bấm biểu tượng con mắt trên từng layer cần nạp lên bản đồ GIS.')
      }
    },
    [onCustomFeaturesChange]
  )

  const handleSetCenterlineLayer = useCallback(
    (layerName) => {
      const next = layerName || null
      setActiveCenterlineLayer(next)
      if (file) {
        handleSubmit(next)
      }
    },
    [file, handleSubmit]
  )

  const handleRecomputeCurrentSource = useCallback(() => {
    if (lastAnalyzedSource === 'wgs84' && wgs84Text.trim()) {
      handleSubmitWgs84()
    } else if (lastAnalyzedSource === 'coords' && coordsText.trim()) {
      handleSubmitCoords()
    } else if (file) {
      handleSubmit()
    } else if (coordsText.trim()) {
      handleSubmitCoords()
    } else if (wgs84Text.trim()) {
      handleSubmitWgs84()
    } else {
      toast.error('Chưa có nguồn dữ liệu để phân tích lại.')
    }
  }, [
    lastAnalyzedSource,
    wgs84Text,
    coordsText,
    file,
    handleSubmit,
    handleSubmitCoords,
    handleSubmitWgs84,
  ])

  // ── Single Source of Truth Engineering Computation ──
  const { metrics: ssotMetrics } = useMemo(() => {
    if (!geoJsonData) {
      return { enrichedGeoJson: null, droneSegments: [], metrics: null }
    }
    return enrichGeoJsonWithEngineeringFeatures(
      geoJsonData,
      roadParams,
      [],
      completedSegments
    )
  }, [geoJsonData, roadParams, completedSegments])

  const normalizedParams = useMemo(
    () => normalizeRoadParams(roadParams),
    [roadParams]
  )
  const isSurfaceAreaProvisional = Boolean(ssotMetrics?.isSurfaceAreaProvisional)
  const analyzedRoadWidth = ssotMetrics?.analyzedRoadWidth ?? null

  // Sync bridge state up to App.jsx so RightInspectorPanel has full access
  useEffect(() => {
    if (onInspectorBridgeChange) {
      onInspectorBridgeChange({
        cadLayerStats,
        cadLayerVisibility: visibleLayers,
        loadingLayers,
        selectedCadLayer: activeCenterlineLayer || '',
        centralMeridian: selectedPresetId === 'unconfigured' ? '' : selectedCm,
        scaleFactor,
        axisOrder,
        crsLifecycleState,
        isCrsStale,
        sourceDataKind: lastAnalyzedSource, // 'cad' | 'coords' | 'wgs84'
        crsConfigured:
          selectedPresetId !== 'unconfigured' &&
          Boolean(selectedCm) &&
          Number.isFinite(parseFloat(selectedCm)),
        isLoading: loading,
        onToggleCadLayer: handleToggleLayer,
        onToggleAllCadLayers: handleToggleAllCadLayers,
        onSelectCadLayerForParse: handleSetCenterlineLayer,
        onRecomputeWidth: handleRecomputeCurrentSource,
      })
    }
  }, [
    onInspectorBridgeChange,
    cadLayerStats,
    visibleLayers,
    loadingLayers,
    activeCenterlineLayer,
    selectedPresetId,
    selectedCm,
    scaleFactor,
    axisOrder,
    crsLifecycleState,
    isCrsStale,
    lastAnalyzedSource,
    loading,
    handleToggleLayer,
    handleToggleAllCadLayers,
    handleSetCenterlineLayer,
    handleRecomputeCurrentSource,
  ])

  const parsedCoordCount = useMemo(() => {
    if (!coordsText.trim()) return 0
    return coordsText
      .trim()
      .split(/\r?\n/)
      .filter((line) => {
        const clean = line.trim()
        return clean && !clean.startsWith('#') && !clean.startsWith('//')
      }).length
  }, [coordsText])

  const sec3FieldStates = useMemo(() => {
    const states = {}
    const geomInputs = dxfGeometryExtraction?.autoFilledInputs || {}
    const geomFields = dxfGeometryExtraction?.fields || {}
    const dirtySet = dirtyFieldsForCurrentScanRef.current || new Set()

    for (const spec of SECTION_3_SPECS) {
      states[spec.key] = resolveParameterFieldState({
        key: spec.key,
        userOverrideVal: roadParams?.[spec.key],
        isUserDirty: dirtySet.has(spec.key),
        dxfExtractedVal: geomInputs[spec.key],
        dxfEvidence: geomFields[spec.key],
        projectVal: activeProject?.params?.[spec.key],
        projectName: activeProject?.name || '',
        projectCode: activeProject?.code || '',
        isTemplate: Boolean(activeProject?.isTemplate),
        isConfirmed: Boolean(activeProject?.confirmedBy && activeProject?.confirmedAt),
      })
    }
    return states
  }, [dxfGeometryExtraction, roadParams, activeProject])

  const missingSec3Fields = useMemo(() => {
    return SECTION_3_SPECS.filter((spec) => {
      const val = roadParams?.[spec.key]
      return val === undefined || val === null || String(val).trim() === ''
    })
  }, [roadParams])

  if (collapsed) return null

  return (
    <aside className="w-[336px] max-w-full h-full bg-[var(--surface-raised)] border-r border-[var(--border)] flex flex-col select-none text-[var(--foreground)] shrink-0 z-20">
      {/* ── Panel Header ── */}
      <div className="h-[40px] px-3.5 border-b border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-between shrink-0">
        <h2 className="text-[11.5px] font-extrabold tracking-wider uppercase text-[var(--foreground)]">
          Thiết lập tuyến
        </h2>
        {setCollapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Thu gọn bảng thiết lập (Bên trái)"
            aria-label="Thu gọn bảng thiết lập (Bên trái)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)] text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <PanelLeftClose className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" />
            <span>Thu gọn</span>
          </button>
        )}
      </div>

      {/* ── Compact Zero-Scroll Friendly Body ── */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain [scrollbar-gutter:stable] divide-y divide-[var(--border-subtle)]">
        {/* ── SECTION 1: DATA INPUT SOURCE ── */}
        <section className="px-3.5 py-3 space-y-2">
          <div className="text-[11px] font-extrabold text-[var(--text-secondary)] uppercase tracking-wider">
            1. Nguồn dữ liệu
          </div>

          {/* Input Mode Segmented Switcher */}
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => handleSwitchInputMode('cad')}
              title="Nhập bản vẽ kỹ thuật AutoCAD (.DXF, .DWG)"
              className={`w-full min-w-0 py-1.5 px-1 rounded-lg text-[11.5px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                inputMode === 'cad'
                  ? '[background:var(--cta-bg)] text-[var(--cta-fg)] shadow-2xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">CAD (.DXF)</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchInputMode('coords')}
              title="Nhập danh sách tọa độ phẳng VN-2000 (X Bắc, Y Đông)"
              className={`w-full min-w-0 py-1.5 px-1 rounded-lg text-[11.5px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                inputMode === 'coords'
                  ? '[background:var(--cta-bg)] text-[var(--cta-fg)] shadow-2xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]'
              }`}
            >
              <Navigation className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">VN-2000</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchInputMode('wgs84')}
              title="Nhập GeoJSON hoặc bảng tọa độ WGS-84 (Lon, Lat)"
              className={`w-full min-w-0 py-1.5 px-1 rounded-lg text-[11.5px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                inputMode === 'wgs84'
                  ? '[background:var(--cta-bg)] text-[var(--cta-fg)] shadow-2xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]'
              }`}
            >
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">WGS-84</span>
            </button>
          </div>

          {/* Mode A: Compact Horizontal CAD File Dropzone */}
          {inputMode === 'cad' ? (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".dxf,.dwg"
                onChange={handleFileChange}
                className="hidden"
              />
              {!file ? (
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`px-3 py-2.5 rounded-xl border border-dashed flex items-center gap-3 cursor-pointer transition-colors ${
                    dragging
                      ? 'border-[var(--accent)] bg-[var(--accent-subtle)]'
                      : 'border-[var(--border)] hover:border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--hover-bg)]'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-[var(--accent-subtle)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-ink)] shrink-0">
                    <Upload className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[12px] font-bold text-[var(--foreground)]">
                      Chọn hoặc kéo thả tệp <span className="text-[var(--accent-ink)]">.DXF</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      AutoCAD DXF / DWG
                    </div>
                  </div>
                </div>
              ) : (
                <div className="px-3 py-2 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCode2 className="w-4 h-4 text-[var(--success)] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[12px] font-bold font-mono text-[var(--foreground)] truncate">
                        {file.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                        {(file.size / (1024 * 1024)).toFixed(2)} MB
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRemoveFile}
                    title="Gỡ bản vẽ"
                    className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-subtle)] transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {candidateLayers.length > 0 && (
                <div className="mt-2">
                  <CandidateLayerSelect
                    candidateLayers={candidateLayers}
                    activeCenterlineLayer={activeCenterlineLayer}
                    onSelectLayer={(lyr) => {
                      setActiveCenterlineLayer(lyr)
                      handleSubmit(lyr)
                    }}
                    disabled={loading}
                  />
                </div>
              )}
            </div>
          ) : inputMode === 'coords' ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11.5px] text-[var(--text-secondary)]">
                <span>Tọa độ (X Bắc, Y Đông):</span>
                <span className="font-mono text-[var(--accent-ink)] tabular-nums font-bold">
                  {parsedCoordCount} điểm
                </span>
              </div>
              <textarea
                rows={3}
                value={coordsText}
                onChange={(e) => setCoordsText(e.target.value)}
                placeholder={'1203568.50, 597842.10\n1203615.20, 597890.40'}
                className="rg-field w-full font-mono tabular-nums text-[12px] resize-y leading-relaxed select-text"
              />
            </div>
          ) : null}

          {inputMode === 'wgs84' && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] text-[11px]">
                <button
                  type="button"
                  onClick={() => setWgs84SubMode('geojson')}
                  className={`py-1 px-2 rounded-md font-bold cursor-pointer transition-colors ${
                    wgs84SubMode === 'geojson'
                      ? 'bg-[var(--surface-raised)] text-[var(--accent-ink)] shadow-2xs border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] border border-transparent'
                  }`}
                >
                  GeoJSON
                </button>
                <button
                  type="button"
                  onClick={() => setWgs84SubMode('coords')}
                  className={`py-1 px-2 rounded-md font-bold cursor-pointer transition-colors ${
                    wgs84SubMode === 'coords'
                      ? 'bg-[var(--surface-raised)] text-[var(--accent-ink)] shadow-2xs border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--foreground)] border border-transparent'
                  }`}
                >
                  Lon, Lat
                </button>
              </div>

              {wgs84SubMode === 'geojson' ? (
                <div className="space-y-1.5">
                  <input
                    ref={geoJsonFileInputRef}
                    type="file"
                    accept=".geojson,.json"
                    onChange={handleGeoJsonFileSelect}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => geoJsonFileInputRef.current?.click()}
                    className="rg-btn w-full justify-start text-[11.5px]"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" />
                    <span className="truncate">
                      {wgs84FileName ? `Tệp: ${wgs84FileName}` : 'Chọn tệp .geojson / .json'}
                    </span>
                  </button>
                  <textarea
                    rows={3}
                    value={wgs84Text}
                    onChange={(e) => setWgs84Text(e.target.value)}
                    placeholder="Dán nội dung GeoJSON (WGS-84)..."
                    className="rg-field w-full font-mono text-[11.5px] resize-y select-text"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <select
                    value={wgs84AxisOrder}
                    onChange={(e) => setWgs84AxisOrder(e.target.value)}
                    className="rg-field w-full text-[11.5px] cursor-pointer"
                  >
                    <option value="LON_LAT">Thứ tự: Kinh độ (Lon), Vĩ độ (Lat)</option>
                    <option value="LAT_LON">Thứ tự: Vĩ độ (Lat), Kinh độ (Lon)</option>
                  </select>
                  <textarea
                    rows={3}
                    value={wgs84Text}
                    onChange={(e) => setWgs84Text(e.target.value)}
                    placeholder={'106.660172, 10.762622\n106.661200, 10.762622'}
                    className="rg-field w-full font-mono text-[12px] resize-y select-text"
                  />
                </div>
              )}

              {wgs84ImportInspection && (
                <div className="p-2 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-1.5 text-[11.5px]">
                  {!wgs84ImportInspection.valid ? (
                    <div className="space-y-2">
                      <div className="flex items-start gap-2 text-[var(--danger)]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{wgs84ImportInspection.error}</span>
                      </div>
                      {singleGpsPointCandidate && (
                        <div
                          data-testid="single-gps-lookup-callout"
                          className="p-2 rounded-lg bg-[var(--surface-raised)] border border-[var(--info-border)] space-y-1.5 text-[11px] text-[var(--text-secondary)]"
                        >
                          <div className="font-bold text-[var(--info)]">
                            Đối chiếu 1 điểm GPS ({singleGpsPointCandidate.lon.toFixed(6)}°, {singleGpsPointCandidate.lat.toFixed(6)}°)
                          </div>
                          <button
                            type="button"
                            data-testid="locate-single-gps-btn"
                            onClick={() => {
                              if (onSwitchTab) onSwitchTab('map')
                              window.dispatchEvent(
                                new CustomEvent('roadguard:locate-wgs84-point', {
                                  detail: singleGpsPointCandidate,
                                })
                              )
                            }}
                            className="w-full py-1.5 px-2 rounded-lg border rg-badge-info font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Compass className="w-3.5 h-3.5 shrink-0" />
                            <span>Xem điểm GPS trên bản đồ</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                        <span>Nhận diện:</span>
                        <span className="font-mono text-[var(--success)] font-bold">
                          Line: {wgs84ImportInspection.summary.lineStringCount} · Poly: {wgs84ImportInspection.summary.polygonCount} · Pt: {wgs84ImportInspection.summary.pointCount}
                        </span>
                      </div>
                      {wgs84ImportInspection.lineStringCandidates?.length > 1 && (
                        <select
                          value={
                            selectedWgs84CandidateId ||
                            wgs84ImportInspection.lineStringCandidates[0]?.id
                          }
                          onChange={(e) => {
                            setSelectedWgs84CandidateId(e.target.value)
                            handleSubmitWgs84(e.target.value)
                          }}
                          className="rg-field w-full text-[11.5px] cursor-pointer"
                        >
                          {wgs84ImportInspection.lineStringCandidates.map((cand) => (
                            <option key={cand.id} value={cand.id}>
                              {cand.name} ({cand.vertexCount} đỉnh · {cand.lengthMeters}m)
                            </option>
                          ))}
                        </select>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* ── SECTION 2: VN-2000 GEODETIC CRS CONFIGURATION (COMPACT) ── */}
        <section className="px-3.5 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-[var(--text-secondary)] uppercase tracking-wider">
              2. Hệ tọa độ VN-2000
            </span>
            <button
              type="button"
              onClick={() => setShowAdvancedCrs((v) => !v)}
              className="text-[11px] font-semibold text-[var(--accent-ink)] hover:underline cursor-pointer whitespace-nowrap"
            >
              {showAdvancedCrs || axisAmbiguityAlert ? 'Ẩn nâng cao' : 'Nâng cao'}
            </button>
          </div>

          {/* Only show alert banner when CRS needs attention (keep status attr in DOM when valid) */}
          {crsLifecycleState === 'UNCONFIGURED' ? (
            <div className="rg-alert rg-alert-warn text-[11px] py-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>Chưa chọn kinh tuyến trục L₀.</span>
            </div>
          ) : crsLifecycleState === 'INVALID_CONFIG' ? (
            <div className="rg-alert rg-alert-error text-[11px] py-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>L₀ phải từ 100° đến 112° và k₀ &gt; 0.</span>
            </div>
          ) : crsLifecycleState === 'STALE' ? (
            <div data-crs-status="STALE" className="rg-alert rg-alert-warn text-[11px] py-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                CRS đã đổi (L₀={selectedCm}°, k₀={scaleFactor}) — bấm <strong>Phân tích lại</strong> để cập nhật.
              </span>
            </div>
          ) : crsLifecycleState === 'ANALYZING' ? (
            <div data-crs-status="ANALYZING" className="rg-alert rg-alert-info text-[11px] py-1.5 items-center">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>Đang phân tích &amp; chuyển đổi VN-2000…</span>
            </div>
          ) : (
            <span data-crs-status="VALID_APPLIED" className="sr-only">
              VN-2000: L₀ = {selectedCm}°, k₀ = {scaleFactor}
            </span>
          )}

          <CrsPresetSelect
            selectedPresetId={selectedPresetId}
            selectedCm={selectedCm}
            scaleFactor={scaleFactor}
            onSelectPreset={handlePresetChange}
            disabled={loading}
          />

          {(showAdvancedCrs || selectedPresetId === 'custom' || crsLifecycleState === 'INVALID_CONFIG') && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-0.5">
                  Kinh tuyến L₀ (°)
                </label>
                <input
                  id="input-central-meridian"
                  data-testid="central-meridian-input"
                  type="number"
                  step="0.05"
                  min="100"
                  max="112"
                  value={selectedCm}
                  onChange={(e) => {
                    handleCrsParamChange()
                    setSelectedCm(e.target.value)
                    setSelectedPresetId('custom')
                  }}
                  className="rg-field w-full py-1.5 font-mono font-bold tabular-nums text-[12px]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-0.5">
                  Múi chiếu (k₀)
                </label>
                <select
                  value={scaleFactor}
                  onChange={(e) => {
                    handleCrsParamChange()
                    setScaleFactor(e.target.value)
                    setSelectedPresetId('custom')
                  }}
                  className="rg-field w-full py-1.5 text-[11.5px] font-medium cursor-pointer"
                >
                  <option value="0.9999">Múi 3° (0.9999)</option>
                  <option value="0.9996">Múi 6° (0.9996)</option>
                </select>
              </div>
            </div>
          )}

          {/* Collapsible Axis Order & Guidance (keeps main view clutter-free) */}
          {(showAdvancedCrs || axisAmbiguityAlert || axisOrder !== 'AUTO') && (
            <div className="pt-1 space-y-2">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-0.5">
                  Thứ tự trục tọa độ
                </label>
                <select
                  value={axisOrder}
                  onChange={(e) => {
                    handleCrsParamChange()
                    setAxisOrder(e.target.value)
                    setAxisAmbiguityAlert(null)
                  }}
                  className="rg-field w-full py-1.5 text-[11.5px] cursor-pointer"
                >
                  <option value="AUTO">Tự động (AUTO)</option>
                  <option value="VN2000_XY">Trắc địa VN: X = Bắc, Y = Đông</option>
                  <option value="CAD_EN">Bản vẽ CAD: E = Đông, N = Bắc</option>
                </select>
              </div>
              <p className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                {VN2000_SURVEY_PRIORITY_GUIDANCE}
              </p>
            </div>
          )}

          {/* Axis Ambiguity Confirmation Box */}
          {axisAmbiguityAlert && (
            <div className="rg-alert rg-alert-warn flex-col space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="text-[11.5px] text-[var(--foreground)] leading-snug">
                  <strong className="text-[var(--warning)] block mb-0.5">Xác nhận trục X/Y:</strong>
                  {axisAmbiguityAlert}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5 w-full">
                <button
                  type="button"
                  onClick={() => handleSubmitCoords('VN2000_XY')}
                  className="py-1.5 px-2 rounded-lg [background:var(--cta-bg)] text-[var(--cta-fg)] font-bold text-[11px] cursor-pointer"
                >
                  X=Bắc, Y=Đông
                </button>
                <button
                  type="button"
                  onClick={() => handleSubmitCoords('CAD_EN')}
                  className="rg-btn py-1.5 px-2 text-[11px]"
                >
                  E=Đông, N=Bắc
                </button>
              </div>
            </div>
          )}
        </section>

        {/* ── SECTION 3: ROAD GEOMETRY & CONCRETE PAVEMENT PARAMETERS ── */}
        <section
          data-testid="road-geometry-section"
          className="px-3.5 py-3 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-[var(--text-secondary)] uppercase tracking-wider">
              3. Thông số mặt đường
            </span>
            {normalizedParams.effectiveSlabLength != null && normalizedParams.slabWidth != null && (
              <span className="text-[10.5px] font-mono font-semibold text-[var(--accent-ink)] tabular-nums whitespace-nowrap">
                Tấm {normalizedParams.effectiveSlabLength.toFixed(1)}×{normalizedParams.slabWidth.toFixed(2)}m
              </span>
            )}
          </div>

          {missingSec3Fields.length > 0 && (
            <div
              data-testid="missing-geometry-alert"
              className="rg-alert rg-alert-error text-[11px] py-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <div className="leading-snug">
                Cần bổ sung: <strong>{missingSec3Fields.map((s) => s.label).join(', ')}</strong>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {SECTION_3_SPECS.map((spec) => {
              const fState = sec3FieldStates[spec.key] || {}
              return (
                <div key={spec.key} className="space-y-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <label
                      htmlFor={`input-${spec.key}`}
                      className="block text-[11px] font-semibold text-[var(--text-muted)] truncate"
                      title={spec.label}
                    >
                      {spec.shortLabel || spec.label}
                    </label>
                    {fState.source !== 'DEFAULT' && (
                      <span
                        data-testid={`source-badge-${spec.key}`}
                        className={`text-[9px] font-bold px-1 py-0 rounded border whitespace-nowrap shrink-0 ${fState.sourceBadgeClass || 'rg-badge-neutral'}`}
                        title={fState.sourceLabel}
                      >
                        {fState.sourceLabel || 'Thiếu'}
                      </span>
                    )}
                  </div>

                  <div className="relative">
                    <input
                      id={`input-${spec.key}`}
                      data-testid={`geometry-input-${spec.key}`}
                      type="number"
                      step={spec.step || 'any'}
                      min={spec.min}
                      max={spec.max}
                      value={roadParams?.[spec.key] ?? ''}
                      placeholder="--"
                      onChange={(e) => updateParam(spec.key, e.target.value)}
                      className={`rg-field w-full py-1.5 pl-2.5 pr-8 font-mono font-bold tabular-nums text-[12px] ${
                        fState.hasConflict
                          ? '!border-[var(--warning)]'
                          : fState.source === 'FROM_DXF'
                          ? '!border-[var(--success)]'
                          : fState.source === 'FROM_PROJECT'
                          ? '!border-[var(--info)]'
                          : ''
                      }`}
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-mono text-[var(--text-muted)]">
                      {spec.unit}
                    </span>
                  </div>

                  {(fState.hasConflict || fState.hasMultipleDxf) && (
                    <div
                      data-testid={`conflict-alert-${spec.key}`}
                      className="p-1.5 rounded-lg bg-[var(--warning-subtle)] border border-[var(--warning-border)] space-y-1 text-[10px]"
                    >
                      <div className="flex items-center gap-1 text-[var(--warning)] font-semibold leading-tight">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>
                          {fState.hasMultipleDxf
                            ? `DXF có ${fState.dxfCandidates?.length || 2} giá trị`
                            : `DXF (${fState.dxfValue}) ≠ Dự án (${fState.projectValue})`}
                        </span>
                      </div>
                      <div className="flex items-center flex-wrap gap-1">
                        {fState.hasMultipleDxf &&
                          fState.dxfCandidates?.map((cand) => (
                            <button
                              key={cand.normalizedValue}
                              type="button"
                              data-testid={`use-dxf-cand-btn-${spec.key}-${cand.normalizedValue}`}
                              onClick={() => updateParam(spec.key, String(cand.normalizedValue))}
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold cursor-pointer border whitespace-nowrap ${
                                String(roadParams?.[spec.key]) === String(cand.normalizedValue)
                                  ? 'rg-badge-success'
                                  : 'bg-[var(--surface-raised)] text-[var(--text-secondary)] border-[var(--border)]'
                              }`}
                            >
                              DXF: {cand.normalizedValue}
                            </button>
                          ))}
                        {!fState.hasMultipleDxf && fState.dxfValue && (
                          <button
                            type="button"
                            data-testid={`use-dxf-btn-${spec.key}`}
                            onClick={() => updateParam(spec.key, fState.dxfValue)}
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold cursor-pointer border whitespace-nowrap ${
                              String(roadParams?.[spec.key]) === String(fState.dxfValue)
                                ? 'rg-badge-success'
                                : 'bg-[var(--surface-raised)] text-[var(--text-secondary)] border-[var(--border)]'
                            }`}
                          >
                            DXF: {fState.dxfValue}
                          </button>
                        )}
                        {fState.projectValue && (
                          <button
                            type="button"
                            data-testid={`use-proj-btn-${spec.key}`}
                            onClick={() => updateParam(spec.key, fState.projectValue)}
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold cursor-pointer border whitespace-nowrap ${
                              String(roadParams?.[spec.key]) === String(fState.projectValue)
                                ? 'rg-badge-info'
                                : 'bg-[var(--surface-raised)] text-[var(--text-secondary)] border-[var(--border)]'
                            }`}
                          >
                            Dự án: {fState.projectValue}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {isSurfaceAreaProvisional && (
            <div className="rg-alert rg-alert-warn text-[11px] py-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                Bề rộng đã đổi ({analyzedRoadWidth ?? '--'}m → {normalizedParams.roadWidth}m). Bấm nút dưới để dựng lại.
              </span>
            </div>
          )}
        </section>
      </div>

      {/* ── Sticky Primary Action Footer ── */}
      <div className="p-3 border-t border-[var(--border)] bg-[var(--surface-subtle)] shrink-0">
        {inputMode === 'wgs84' ? (
          <button
            type="button"
            disabled={loading}
            onClick={() => handleSubmitWgs84()}
            className="w-full py-2.5 px-4 rounded-xl [background:var(--cta-bg)] hover:[background:var(--cta-hover-bg)] disabled:opacity-60 text-[var(--cta-fg)] font-bold text-[13px] flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer"
          >
            <span>Xử Lý WGS-84 &amp; Dựng Tuyến</span>
          </button>
        ) : inputMode === 'coords' ? (
          <button
            type="button"
            disabled={loading}
            onClick={() => handleSubmitCoords()}
            className="w-full py-2.5 px-4 rounded-xl [background:var(--cta-bg)] hover:[background:var(--cta-hover-bg)] disabled:opacity-60 text-[var(--cta-fg)] font-bold text-[13px] flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>Đang xử lý tọa độ…</span>
              </>
            ) : isSurfaceAreaProvisional && lastAnalyzedSource === 'coords' ? (
              <>
                <RefreshCw className="w-4 h-4 shrink-0" />
                <span>Cập Nhật Mặt Đường (B = {normalizedParams.roadWidth}m)</span>
              </>
            ) : (
              <span>Xử Lý Tọa Độ &amp; Dựng Tuyến</span>
            )}
          </button>
        ) : (
          <button
            type="button"
            data-testid="analyze-route-btn"
            disabled={loading || scanningDxf}
            onClick={() => handleSubmit()}
            className="w-full py-2.5 px-4 rounded-xl [background:var(--cta-bg)] hover:[background:var(--cta-hover-bg)] disabled:opacity-60 disabled:cursor-not-allowed text-[var(--cta-fg)] font-bold text-[13px] flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>Đang bóc tách &amp; dựng tuyến…</span>
              </>
            ) : scanningDxf ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>Đang quét DXF…</span>
              </>
            ) : isCrsStale && file ? (
              <>
                <RefreshCw className="w-4 h-4 shrink-0" />
                <span>Áp Dụng CRS Mới (L₀ = {selectedCm}°)</span>
              </>
            ) : isSurfaceAreaProvisional ? (
              <>
                <RefreshCw className="w-4 h-4 shrink-0" />
                <span>Dựng Lại Mặt Đường (B = {normalizedParams.roadWidth}m)</span>
              </>
            ) : (
              <span>Phân Tích &amp; Dựng Tuyến</span>
            )}
          </button>
        )}
      </div>
    </aside>
  )
}
