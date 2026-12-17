interface ClearframeLogoProps {
  size?: number;
  className?: string;
}

/** Minimalist white Origami crane — identical geometry to src-tauri/icons/icon.ico */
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
      <polygon points="14.5,16.5 17.8,3.8 21.2,15.2" fill="#B8C0CC" />
      <polygon points="3.2,11.8 14.5,16.5 10.6,20.6" fill="#C6CDD8" />
      <polygon points="3.2,11.8 10.6,20.6 13.0,22.8" fill="#DCE2EA" />
      <polygon points="10.6,20.6 14.5,16.5 22.2,18.8" fill="#D4DAE4" />
      <polygon points="10.6,20.6 22.2,18.8 16.8,25.0" fill="#B0B8C4" />
      <polygon points="19.5,15.6 22.2,18.8 25.6,9.2" fill="#EEF2F8" />
      <polygon points="22.2,18.8 25.6,9.2 24.2,15.4" fill="#CCD3DE" />
      <polygon points="25.6,9.2 29.6,12.2 24.5,12.6" fill="#FFFFFF" />
      <polygon points="6.8,4.8 19.5,15.6 14.5,16.5" fill="#FFFFFF" />
      <polygon points="6.8,4.8 14.5,16.5 10.8,16.4" fill="#F4F7FB" />
      <polygon points="14.5,16.5 19.5,15.6 22.2,18.8" fill="#FCFDFF" />
    </svg>
  );
}
