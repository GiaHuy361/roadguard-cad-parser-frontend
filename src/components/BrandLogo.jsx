import brandLogoUrl from '../assets/brand-logo.webp'

export default function BrandLogo({ subtitle = 'CAD & GIS Studio', size = 'md' }) {
  const imgSize = size === 'sm' ? 'size-8' : 'size-9'
  return (
    <span className="inline-flex items-center gap-2.5 min-w-0">
      <img
        src={brandLogoUrl}
        alt="Logo Công ty TNHH Xây dựng Bê tông Hoàng Hải"
        width={36}
        height={36}
        decoding="async"
        className={`${imgSize} shrink-0 rounded-full object-cover ring-2 ring-[#f97316]/55 shadow-xs bg-white`}
      />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-[13.5px] font-extrabold tracking-[0.04em] text-[var(--foreground)] whitespace-nowrap">
          HOÀNG HẢI
        </span>
        {subtitle && (
          <span className="truncate text-[11px] font-semibold text-[var(--accent-ink)] whitespace-nowrap">
            {subtitle}
          </span>
        )}
      </span>
    </span>
  )
}
