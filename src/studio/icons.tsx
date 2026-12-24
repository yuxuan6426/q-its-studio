type IconProps = { size?: number; className?: string }

/** Clean geometric quantum-circuit & diagnostic node icon (replaces mystical sparkles) */
export function AssistantIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className ? 'lucide ' + className : 'lucide'}
    >
      <path d="M3 8h4M15 8h6M3 16h7M14 16h7" />
      <rect x="7" y="4.5" width="8" height="7" rx="1.5" />
      <circle cx="12" cy="16" r="2.2" />
      <path d="M12 11.5V13.8" />
    </svg>
  )
}

/** Precision calibration / circuit-optimization icon (replaces magic wand) */
export function OptimizeIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className ? 'lucide ' + className : 'lucide'}
    >
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
      <path d="M4 12h16" strokeDasharray="2 3" />
    </svg>
  )
}

/** Unit-circle phasor diagram icon (mathematically accurate for complex amplitude phase) */
export function PhasorIcon({ size = 15, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className ? 'lucide ' + className : 'lucide'}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 12l5.2-5.2" />
      <path d="M13.5 6.8h3.7v3.7" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** Layered canvas preview icon for AI draft overlay */
export function CanvasPreviewIcon({ size = 15, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className ? 'lucide ' + className : 'lucide'}
    >
      <rect x="3" y="4" width="13" height="11" rx="2" />
      <path d="M8 19h11a2 2 0 0 0 2-2V9" strokeDasharray="3 2.5" />
      <path d="M6.5 9.5h6" />
    </svg>
  )
}

/** Sidebar rail collapse / expand icon */
export function RailToggleIcon({ collapsed = false, size = 16 }: { collapsed?: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="lucide"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
      {collapsed ? <path d="M11 9l-3 3 3 3" /> : <path d="M9 9l3 3-3 3" />}
    </svg>
  )
}
