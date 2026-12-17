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
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="7.5"
        fill="#111318"
        stroke="rgba(255,255,255,0.12)"
        strokeWidth="1"
      />
      {/* Main minimalist open frame */}
      <path
        d="M17.5 8.5H11C9.61929 8.5 8.5 9.61929 8.5 11V21C8.5 22.3807 9.61929 23.5 11 23.5H21C22.3807 23.5 23.5 22.3807 23.5 21V14.5"
        stroke="#F4F4F5"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Precision emerald corner accent */}
      <path
        d="M19.5 7.5H22.5C23.6046 7.5 24.5 8.39543 24.5 9.5V12.5"
        stroke="#34D399"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
