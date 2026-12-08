import React, { useState } from 'react'
import {
  X,
  Building2,
  CheckCircle2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Copy,
  Info,
} from 'lucide-react'
import {
  DEFAULT_PROJECT_PROFILES,
  SECTION_3_SPECS,
} from '../utils/projectProfiles'

export default function ProjectProfileModal({
  isOpen,
  onClose,
  profiles,
  activeProjectId,
  onSelectProject,
  onSaveProfiles,
}) {
  const [selectedEditId, setSelectedEditId] = useState(activeProjectId)
  const [editingProfile, setEditingProfile] = useState(() => {
    const found = profiles.find((p) => p.id === activeProjectId) || profiles[0]
    return found ? JSON.parse(JSON.stringify(found)) : null
  })
  const [engineerNameInput, setEngineerNameInput] = useState(() => {
    const found = profiles.find((p) => p.id === activeProjectId) || profiles[0]
    return found?.confirmedBy || ''
  })
  const [hasChanges, setHasChanges] = useState(false)

  if (!isOpen) return null

  const handleSelectToEdit = (id) => {
    const found = profiles.find((p) => p.id === id)
    if (found) {
      setSelectedEditId(id)
      setEditingProfile(JSON.parse(JSON.stringify(found)))
      setEngineerNameInput(found.confirmedBy || '')
      setHasChanges(false)
    }
  }

  const handleParamChange = (field, val) => {
    if (!editingProfile) return
    setEditingProfile((prev) => ({
      ...prev,
      confirmedAt: null,
      confirmedBy: null,
      params: {
        ...prev.params,
        [field]: val,
      },
    }))
    setHasChanges(true)
  }

  const handleMetaChange = (field, val) => {
    if (!editingProfile) return
    setEditingProfile((prev) => ({
      ...prev,
      [field]: val,
    }))
    setHasChanges(true)
  }

  const handleCrsChange = (field, val) => {
    if (!editingProfile) return
    setEditingProfile((prev) => ({
      ...prev,
      crs: {
        ...prev.crs,
        [field]: val,
      },
    }))
    setHasChanges(true)
  }

  const handleSaveCurrent = () => {
    if (!editingProfile) return
    const updated = profiles.map((p) =>
      p.id === editingProfile.id ? editingProfile : p
    )
    onSaveProfiles(updated)
    setHasChanges(false)
  }

  const handleCreateNew = () => {
    const newId = `project-${Date.now()}`
    const newProfile = {
      id: newId,
      name: 'Dự án Mới (Chưa đặt tên)',
      code: `DA-${new Date().getFullYear()}`,
      description: 'Hồ sơ thiết kế kỹ thuật mới được khởi tạo (Bắt đầu trống)',
      isTemplate: false,
      crs: {
        province: 'Lâm Đồng',
        centralMeridian: '107.75',
        scaleFactor: '0.9999',
        axisOrder: 'AUTO',
      },
      params: {
        roadWidth: '',
        laneCount: '',
        segmentLength: '',
        slabLength: '',
        slabThicknessCentimeters: '',
        contractionJointSpacingMeters: '',
        expansionJointSpacingMeters: '',
        expansionJointGapMillimeters: '',
        surveyWidthMeters: '',
      },
      confirmedAt: null,
      confirmedBy: null,
    }
    const updated = [...profiles, newProfile]
    onSaveProfiles(updated)
    setSelectedEditId(newId)
    setEditingProfile(newProfile)
    setEngineerNameInput('')
    onSelectProject(newId)
    setHasChanges(false)
  }

  const handleDuplicate = () => {
    if (!editingProfile) return
    const newId = `project-copy-${Date.now()}`
    const duplicated = {
      ...editingProfile,
      id: newId,
      name: `${editingProfile.name} (Bản sao)`,
      code: `${editingProfile.code}-COPY`,
      isTemplate: false,
      confirmedAt: null,
      confirmedBy: null,
    }
    const updated = [...profiles, duplicated]
    onSaveProfiles(updated)
    setSelectedEditId(newId)
    setEditingProfile(duplicated)
    setEngineerNameInput('')
    setHasChanges(false)
  }

  const handleDelete = (id) => {
    const toDelete = profiles.find((p) => p.id === id)
    if (toDelete?.isTemplate) {
      alert('Không thể xóa hồ sơ mẫu của hệ thống.')
      return
    }
    const updated = profiles.filter((p) => p.id !== id)
    onSaveProfiles(updated)
    const nextProf = updated[0] || null
    setSelectedEditId(nextProf?.id || null)
    setEditingProfile(nextProf ? JSON.parse(JSON.stringify(nextProf)) : null)
    if (activeProjectId === id) {
      onSelectProject(nextProf?.id || '')
    }
    setHasChanges(false)
  }

  const handleResetDefaults = () => {
    if (confirm('Xóa toàn bộ hồ sơ dự án đã lưu và đưa về danh sách trống?')) {
      onSaveProfiles(DEFAULT_PROJECT_PROFILES)
      const def = DEFAULT_PROJECT_PROFILES[0] || null
      setSelectedEditId(def?.id || null)
      setEditingProfile(def ? JSON.parse(JSON.stringify(def)) : null)
      onSelectProject(def?.id || '')
      setHasChanges(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="project-profile-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-4xl max-h-[90vh] bg-[var(--surface-raised)] border border-[var(--border)] rounded-2xl shadow-[var(--shadow-floating)] flex flex-col overflow-hidden text-[var(--foreground)]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-subtle)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-ink)] shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-[15px] font-extrabold text-[var(--foreground)]">
                Quản Lý Bộ Thông Số Dự Án
              </h2>
              <p className="text-[11.5px] text-[var(--text-secondary)]">
                Khai báo thông số kỹ thuật chuẩn của dự án để tự điền và kiểm chứng bản vẽ DXF
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content: Split Pane */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
          {/* Left Column: Project List */}
          <div className="w-full md:w-72 border-b md:border-b-0 md:border-r border-[var(--border)] bg-[var(--surface-subtle)]/65 flex flex-col shrink-0 max-h-48 md:max-h-none">
            <div className="p-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                Danh sách dự án ({profiles.length})
              </span>
              <button
                type="button"
                onClick={handleCreateNew}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg [background:var(--cta-bg)] hover:[background:var(--cta-hover-bg)] text-[var(--cta-fg)] text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Thêm</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-3">
              {profiles.filter((p) => !p.isTemplate).length > 0 && (
                <div className="space-y-1.5">
                  <div className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Hồ sơ dự án dùng thật
                  </div>
                  {profiles
                    .filter((p) => !p.isTemplate)
                    .map((p) => {
                      const isActive = p.id === activeProjectId
                      const isSelected = p.id === selectedEditId
                      return (
                        <div
                          key={p.id}
                          onClick={() => handleSelectToEdit(p.id)}
                          className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                            isSelected
                              ? 'bg-[var(--selected-bg)] border-[var(--selected-border)] text-[var(--foreground)]'
                              : 'bg-[var(--surface-raised)] border-[var(--border)] hover:border-[var(--border-strong)] text-[var(--text-secondary)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 mb-1 flex-wrap">
                            <span className="text-[10.5px] font-mono font-bold px-1.5 py-0.5 rounded border rg-badge-info whitespace-nowrap shrink-0">
                              {p.code || 'DA'}
                            </span>
                            <div className="flex items-center gap-1 flex-wrap">
                              {p.confirmedBy && p.confirmedAt ? (
                                <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded border rg-badge-success whitespace-nowrap shrink-0">
                                  Đã xác nhận
                                </span>
                              ) : (
                                <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded border rg-badge-neutral whitespace-nowrap shrink-0">
                                  Chưa xác nhận
                                </span>
                              )}
                              {isActive && (
                                <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold px-1.5 py-0.5 rounded border rg-badge-accent whitespace-nowrap shrink-0">
                                  <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                                  <span>Chọn</span>
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-[12px] font-bold text-[var(--foreground)] truncate" title={p.name}>
                            {p.name}
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)] font-mono truncate mt-0.5">
                            B={p.params?.roadWidth || '-'}m • Cọc={p.params?.segmentLength || '-'}m • Tấm={p.params?.slabLength || '-'}m
                          </div>
                        </div>
                      )
                    })}
                </div>
              )}

              {profiles.filter((p) => !p.isTemplate).length === 0 && (
                <div className="p-3 text-center text-[11.5px] text-[var(--text-muted)] leading-relaxed">
                  Chưa có hồ sơ dự án nào. Bấm <strong className="text-[var(--foreground)]">+ Thêm</strong> ở trên để tạo hồ sơ dự án thật.
                </div>
              )}
            </div>

            <div className="p-2 border-t border-[var(--border)] bg-[var(--surface-subtle)]">
              <button
                type="button"
                onClick={handleResetDefaults}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Khôi phục mặc định</span>
              </button>
            </div>
          </div>

          {/* Right Column: Project Details & Parameters Editor */}
          {editingProfile ? (
            <div className="flex-1 overflow-y-auto p-5 space-y-5 min-h-0">
              {/* Top Banner: Activation & Template status */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-[var(--foreground)] flex items-center gap-2 flex-wrap">
                    <span>{editingProfile.name}</span>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-md border rg-badge-info whitespace-nowrap shrink-0">
                      {editingProfile.code}
                    </span>
                    {editingProfile.isTemplate ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border rg-badge-warning whitespace-nowrap shrink-0">
                        Hồ sơ mẫu / kiểm thử
                      </span>
                    ) : editingProfile.confirmedBy && editingProfile.confirmedAt ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border rg-badge-success whitespace-nowrap shrink-0">
                        Đã xác nhận hồ sơ
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md border rg-badge-neutral whitespace-nowrap shrink-0">
                        Chưa xác nhận
                      </span>
                    )}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)] mt-1">
                    {editingProfile.confirmedBy && editingProfile.confirmedAt ? (
                      <>Xác nhận bởi: <strong className="text-[var(--foreground)]">{editingProfile.confirmedBy}</strong> • Ngày: {editingProfile.confirmedAt}</>
                    ) : (
                      <span className="italic">Chưa có thông tin xác nhận thực tế (Hồ sơ mới khởi tạo để trống)</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {editingProfile.id !== activeProjectId ? (
                    <button
                      type="button"
                      onClick={() => onSelectProject(editingProfile.id)}
                      className="px-3 py-1.5 rounded-lg [background:var(--cta-bg)] hover:[background:var(--cta-hover-bg)] text-[var(--cta-fg)] font-bold text-[12px] cursor-pointer whitespace-nowrap"
                    >
                      Đặt làm dự án đang chọn
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11.5px] font-bold px-2.5 py-1 rounded-lg border rg-badge-success whitespace-nowrap shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Đang chọn cho Studio</span>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleDuplicate}
                    title="Nhân bản bộ thông số này để tạo dự án dùng thật"
                    className="rg-btn p-1.5"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  {profiles.length > 1 && (
                    <button
                      type="button"
                      disabled={Boolean(editingProfile.isTemplate)}
                      onClick={() => handleDelete(editingProfile.id)}
                      title={editingProfile.isTemplate ? 'Không thể xóa hồ sơ mẫu hệ thống' : 'Xóa dự án này'}
                      className={`p-1.5 rounded-lg border transition-colors ${
                        editingProfile.isTemplate
                          ? 'opacity-30 border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] cursor-not-allowed'
                          : 'rg-badge-danger hover:opacity-85 cursor-pointer'
                      }`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Dedicated Dossier Confirmation Section */}
              <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11.5px] font-extrabold text-[var(--text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
                    <span>Xác nhận hồ sơ kỹ thuật dự án</span>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-md border whitespace-nowrap shrink-0 ${
                      editingProfile.confirmedBy && editingProfile.confirmedAt
                        ? 'rg-badge-success'
                        : 'rg-badge-warning'
                    }`}
                  >
                    {editingProfile.confirmedBy && editingProfile.confirmedAt
                      ? `Đã xác nhận: ${editingProfile.confirmedBy} (${editingProfile.confirmedAt})`
                      : 'Chưa có xác nhận thực tế'}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Chỉ ghi người xác nhận và ngày xác nhận khi có thao tác xác nhận thực tế từ kỹ sư dự án.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    data-testid="engineer-name-input"
                    placeholder="Họ tên kỹ sư / người xác nhận (ví dụ: KS. Nguyễn Văn A)"
                    value={engineerNameInput}
                    onChange={(e) => setEngineerNameInput(e.target.value)}
                    className="rg-field flex-1 text-[12.5px]"
                  />
                  <button
                    type="button"
                    data-testid="confirm-dossier-btn"
                    disabled={!engineerNameInput.trim()}
                    onClick={() => {
                      const name = engineerNameInput.trim()
                      if (!name) {
                        alert('Vui lòng nhập họ tên hoặc chức vụ kỹ sư xác nhận trước khi lưu.')
                        return
                      }
                      const today = new Date().toISOString().slice(0, 10)
                      const updatedProf = { ...editingProfile, confirmedBy: name, confirmedAt: today }
                      setEditingProfile(updatedProf)
                      const updatedList = profiles.map((p) => p.id === editingProfile.id ? updatedProf : p)
                      onSaveProfiles(updatedList)
                      setHasChanges(false)
                    }}
                    className={`px-3.5 py-2 rounded-lg font-bold text-[12px] whitespace-nowrap transition-all border ${
                      engineerNameInput.trim()
                        ? 'rg-badge-success hover:opacity-90 cursor-pointer'
                        : 'bg-[var(--disabled-bg)] text-[var(--disabled-fg)] border-[var(--border)] cursor-not-allowed'
                    }`}
                  >
                    Xác nhận hồ sơ
                  </button>
                </div>
              </div>

              {/* General Project Metadata */}
              <div className="space-y-3">
                <div className="text-[11.5px] font-extrabold text-[var(--text-secondary)] uppercase tracking-wider">
                  Thông tin hồ sơ dự án
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--text-secondary)]">Tên dự án</label>
                    <input
                      type="text"
                      value={editingProfile.name || ''}
                      onChange={(e) => handleMetaChange('name', e.target.value)}
                      className="rg-field w-full text-[12.5px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--text-secondary)]">Mã dự án (Code)</label>
                    <input
                      type="text"
                      value={editingProfile.code || ''}
                      onChange={(e) => handleMetaChange('code', e.target.value)}
                      className="rg-field w-full font-mono text-[12.5px]"
                    />
                  </div>
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--text-secondary)]">Mô tả phạm vi / Ghi chú</label>
                    <input
                      type="text"
                      value={editingProfile.description || ''}
                      onChange={(e) => handleMetaChange('description', e.target.value)}
                      className="rg-field w-full text-[12.5px]"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3 Parameters */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11.5px] font-extrabold text-[var(--text-secondary)] uppercase tracking-wider">
                    Mục 3: Thông số hình học &amp; Tấm BTXM
                  </div>
                  <span className="text-[11px] text-[var(--accent-ink)] font-semibold">
                    Tự điền khi nạp DXF (nếu DXF thiếu)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {SECTION_3_SPECS.map((spec) => (
                    <div key={spec.key} className="space-y-1">
                      <label className="text-[12px] font-semibold text-[var(--text-secondary)] flex items-center justify-between">
                        <span>{spec.label}</span>
                        <span className="text-[var(--text-muted)] font-mono text-[11px]">[{spec.unit}]</span>
                      </label>
                      <input
                        type="number"
                        step={spec.step || 'any'}
                        min={spec.min}
                        max={spec.max}
                        value={editingProfile.params?.[spec.key] ?? ''}
                        placeholder="Để trống nếu chưa xác nhận"
                        onChange={(e) => handleParamChange(spec.key, e.target.value)}
                        className="rg-field w-full font-mono font-bold text-[12.5px]"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Corridor Survey Width & CRS */}
              <div className="space-y-3">
                <div className="text-[11.5px] font-extrabold text-[var(--text-secondary)] uppercase tracking-wider">
                  Khảo sát &amp; Hệ quy chiếu VN-2000
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--text-secondary)]">
                      Bề rộng khảo sát mặc định (m)
                    </label>
                    <input
                      type="number"
                      step="1"
                      value={editingProfile.params?.surveyWidthMeters ?? ''}
                      placeholder="VD: 14.0"
                      onChange={(e) => handleParamChange('surveyWidthMeters', e.target.value)}
                      className="rg-field w-full font-mono font-bold text-[12.5px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--text-secondary)]">
                      Kinh tuyến trục L₀ (Độ)
                    </label>
                    <input
                      type="text"
                      value={editingProfile.crs?.centralMeridian ?? '107.75'}
                      placeholder="VD: 107.75"
                      onChange={(e) => handleCrsChange('centralMeridian', e.target.value)}
                      className="rg-field w-full font-mono text-[12.5px]"
                    />
                  </div>
                </div>
              </div>

              {/* Information Note */}
              <div className="rg-alert rg-alert-info text-[12px]">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong className="block">Quy tắc ưu tiên tự động điền:</strong>
                  <span className="text-[var(--foreground)]">
                    Khi nạp file DXF, hệ thống ưu tiên số đọc được có căn cứ rõ từ bản vẽ. Nếu DXF thiếu, các ô sẽ nhận giá trị của bộ thông số dự án này. Kỹ sư có thể chỉnh sửa cho từng bản vẽ cụ thể mà không làm thay đổi hồ sơ dự án gốc.
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center p-6 text-[var(--text-muted)]">
              Chọn hoặc tạo dự án để chỉnh sửa thông số
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3 border-t border-[var(--border)] bg-[var(--surface-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="text-[11.5px] text-[var(--text-muted)]">
            {hasChanges ? (
              <span className="text-[var(--warning)] font-semibold">Có thay đổi chưa lưu</span>
            ) : (
              <span>Dữ liệu đã được lưu trữ</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rg-btn px-4 py-1.5 text-[12.5px]"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handleSaveCurrent}
              disabled={!hasChanges}
              className="px-4 py-1.5 rounded-lg [background:var(--cta-bg)] hover:[background:var(--cta-hover-bg)] disabled:opacity-50 text-[var(--cta-fg)] text-[12.5px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4 shrink-0" />
              <span>Lưu thay đổi</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
