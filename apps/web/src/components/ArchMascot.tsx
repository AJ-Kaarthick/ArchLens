import React from 'react';

export type ArchMascotSize = 'sm' | 'md' | 'lg';
export type ArchMascotMood = 'idle' | 'scanning' | 'alert' | 'sleeping';

export interface ArchMascotProps {
  size?: ArchMascotSize;
  mood?: ArchMascotMood;
  className?: string;
  label?: string;
}

const SIZE_CLASSES: Record<ArchMascotSize, string> = {
  sm: 'w-9 h-9',
  md: 'w-14 h-14',
  lg: 'w-24 h-24',
};

export const ArchMascot: React.FC<ArchMascotProps> = ({
  size = 'md',
  mood = 'idle',
  className = '',
  label,
}) => {
  const isScanning = mood === 'scanning';
  const isAlert = mood === 'alert';
  const isSleeping = mood === 'sleeping';

  const accentStroke = isAlert ? '#f59e0b' : isSleeping ? '#64748b' : '#22d3ee';
  const secondaryGlow = isAlert ? '#ef4444' : isSleeping ? '#475569' : '#3b82f6';
  const earFill = isAlert ? '#451a03' : isSleeping ? '#0f172a' : '#082f49';

  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${SIZE_CLASSES[size]} select-none shrink-0 ${className}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {/* Blueprint corner calibration marks */}
      <path
        d="M8 16V8H16M80 8H88V16M88 80V88H80M16 88H8V80"
        stroke={accentStroke}
        strokeOpacity="0.28"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {/* Ambient lens halo when scanning */}
      {isScanning && (
        <circle
          cx="60"
          cy="49"
          r="18"
          stroke={accentStroke}
          strokeOpacity="0.35"
          strokeWidth="1.2"
          strokeDasharray="4 3"
          className="arch-mascot-scanring"
        />
      )}

      {/* Left & Right Mechanical Cat Ears */}
      <path
        d="M22 36L18 13L39 26Z"
        fill="#0f172a"
        stroke="#334155"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M24 31L22 19L34 27Z" fill={earFill} stroke={accentStroke} strokeOpacity="0.7" strokeWidth="1" />

      <path
        d="M74 36L78 13L57 26Z"
        fill="#0f172a"
        stroke="#334155"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M72 31L74 19L62 27Z" fill={earFill} stroke={accentStroke} strokeOpacity="0.7" strokeWidth="1" />

      {/* Head Chassis */}
      <path
        d="M20 35C20 28 28 24 48 24C68 24 76 28 76 35L80 54C80 68 67 77 48 77C29 77 16 68 16 54L20 35Z"
        fill="#0f172a"
        stroke="#475569"
        strokeWidth="2"
      />

      {/* Inner Blueprint Chassis Plate */}
      <path
        d="M24 37C24 32 31 28.5 48 28.5C65 28.5 72 32 72 37L75 53C75 64 64 72 48 72C32 72 21 64 21 53L24 37Z"
        fill="#111827"
        stroke={accentStroke}
        strokeOpacity="0.22"
        strokeWidth="1"
      />

      {/* Forehead Telemetry Crest */}
      <path d="M44 28.5H52L50 34H46L44 28.5Z" fill={secondaryGlow} fillOpacity="0.5" />
      <line x1="48" y1="24" x2="48" y2="28.5" stroke={accentStroke} strokeOpacity="0.6" strokeWidth="1.5" />

      {/* Mechanical Whisker Traces */}
      <path
        d="M11 51H22M13 57H23M85 51H74M83 57H73"
        stroke={accentStroke}
        strokeOpacity="0.45"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {/* Right Optical Visor Eye (Left Side in View) */}
      <rect
        x="26"
        y="42"
        width="16"
        height="13"
        rx="4"
        fill="#020617"
        stroke="#334155"
        strokeWidth="1.5"
      />
      {isSleeping ? (
        <path
          d="M29 49C31 51.5 37 51.5 39 49"
          stroke={accentStroke}
          strokeWidth="2"
          strokeLinecap="round"
        />
      ) : (
        <rect
          x="29.5"
          y="46.5"
          width="9"
          height="3.5"
          rx="1.75"
          fill={accentStroke}
          className={isScanning ? 'arch-mascot-aperture' : undefined}
        />
      )}

      {/* Left Camera-Aperture Lens Eye (Hero Optical Sensor) */}
      <circle cx="60" cy="49" r="13.5" fill="#020617" stroke="#475569" strokeWidth="2" />
      <circle
        cx="60"
        cy="49"
        r="10.5"
        fill="#09152b"
        stroke={accentStroke}
        strokeOpacity="0.85"
        strokeWidth="1.4"
      />
      {/* Aperture iris blades */}
      <path
        d="M60 39.5L65 44L68.5 49L65 54L60 58.5L55 54L51.5 49L55 44Z"
        stroke={secondaryGlow}
        strokeOpacity="0.65"
        strokeWidth="1"
        fill="#0c1e38"
      />
      {isSleeping ? (
        <path
          d="M54 49.5C56.5 52 63.5 52 66 49.5"
          stroke={accentStroke}
          strokeWidth="2"
          strokeLinecap="round"
        />
      ) : (
        <g className={isScanning ? 'arch-mascot-aperture' : undefined}>
          <circle cx="60" cy="49" r="5" fill={secondaryGlow} fillOpacity="0.35" />
          <circle cx="60" cy="49" r="3.4" fill={accentStroke} />
          <circle cx="61.8" cy="47.2" r="1.2" fill="#ecfeff" />
        </g>
      )}

      {/* Nose & Precision Cat Mouth */}
      <path d="M46 60H50L48 63L46 60Z" fill={accentStroke} fillOpacity="0.85" />
      <path
        d="M42 66L45.5 67.5L48 64.5L50.5 67.5L54 66"
        stroke="#64748b"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Collar Blueprint Node */}
      <rect x="39" y="75" width="18" height="4" rx="2" fill="#1e293b" stroke={accentStroke} strokeOpacity="0.4" strokeWidth="1" />
    </svg>
  );
};
