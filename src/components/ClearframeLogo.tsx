interface ClearframeLogoProps {
  size?: number;
  className?: string;
}

export function ClearframeLogo({ size = 28, className = "" }: ClearframeLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Clearframe"
    >
      <defs>
        <linearGradient id="cf-bg" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#161b26" />
          <stop offset="100%" stopColor="#0b0d12" />
        </linearGradient>
        <linearGradient id="cf-glass" x1="10" y1="10" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.42" />
          <stop offset="50%" stopColor="#34d399" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.1" />
        </linearGradient>
      </defs>

      {/* Obsidian squircle */}
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="7.5"
        fill="url(#cf-bg)"
        stroke="rgba(255,255,255,0.14)"
        strokeWidth="1"
      />

      {/* Centered "clear" crystalline glass pane */}
      <rect
        x="10.2"
        y="10.2"
        width="11.6"
        height="11.6"
        rx="2.4"
        fill="url(#cf-glass)"
        stroke="rgba(186,246,238,0.65)"
        strokeWidth="0.9"
      />
      {/* Diagonal glass sheen */}
      <path
        d="M11.6 17.5L17.5 11.6"
        stroke="rgba(255,255,255,0.5)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      {/* Precision inner highlight dot */}
      <circle cx="19.3" cy="12.7" r="0.9" fill="#6ee7b7" />

      {/* Four precision optical frame corner brackets */}
      <path
        d="M6.8 12.2V9.4C6.8 7.96 7.96 6.8 9.4 6.8H12.2"
        stroke="#F4F4F5"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M19.8 6.8H22.6C24.04 6.8 25.2 7.96 25.2 9.4V12.2"
        stroke="#F4F4F5"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M25.2 19.8V22.6C25.2 24.04 24.04 25.2 22.6 25.2H19.8"
        stroke="#F4F4F5"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M12.2 25.2H9.4C7.96 25.2 6.8 24.04 6.8 22.6V19.8"
        stroke="#F4F4F5"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}
