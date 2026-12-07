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

  const rimColor = isAlert ? '#fbbf24' : isSleeping ? '#64748b' : '#38bdf8';
  const glowColor = isAlert ? '#f59e0b' : isSleeping ? '#475569' : '#22d3ee';
  const innerEarFill = isAlert ? '#451a03' : isSleeping ? '#0f172a' : '#0c4a6e';
  const noseColor = isAlert ? '#fbbf24' : isSleeping ? '#64748b' : '#7dd3fc';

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
      {/* Subtle Blueprint corner calibration brackets */}
      <path
        d="M9 17V9H17M79 9H87V17M87 79V87H79M17 87H9V79"
        stroke={glowColor}
        strokeOpacity="0.28"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* Ambient scanning halo around camera-lens eye */}
      {isScanning && (
        <circle
          cx="61"
          cy="48"
          r="15"
          stroke={glowColor}
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeDasharray="3.5 3"
          className="arch-mascot-scanring"
        />
      )}

      {/* Left Cat Ear (curved organic feline profile) */}
      <path
        d="M21 39C18 27 19 14 23 12C27 10 36 18 41 25Z"
        fill="#1e293b"
        stroke={rimColor}
        strokeOpacity="0.8"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M24 33C22.5 25 23 18 25 17C27.5 16 33 21 36 26Z"
        fill={innerEarFill}
        stroke={glowColor}
        strokeOpacity="0.65"
        strokeWidth="1"
        strokeLinejoin="round"
      />

      {/* Right Cat Ear (curved organic feline profile) */}
      <path
        d="M75 39C78 27 77 14 73 12C69 10 60 18 55 25Z"
        fill="#1e293b"
        stroke={rimColor}
        strokeOpacity="0.8"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M72 33C73.5 25 73 18 71 17C68.5 16 63 21 60 26Z"
        fill={innerEarFill}
        stroke={glowColor}
        strokeOpacity="0.65"
        strokeWidth="1"
        strokeLinejoin="round"
      />

      {/* Plump Rounded Feline Head */}
      <path
        d="M17 49C17 31 28 22 48 22C68 22 79 31 79 49C79 65 66 75 48 75C30 75 17 65 17 49Z"
        fill="#1e293b"
        stroke={rimColor}
        strokeOpacity="0.85"
        strokeWidth="2"
      />

      {/* Subtle inner cheek/face shading for depth against dark slate */}
      <path
        d="M21 50C21 36 30 27 48 27C66 27 75 36 75 50C75 63 64 71 48 71C32 71 21 63 21 50Z"
        fill="#0f172a"
      />

      {/* Soft muzzle highlight */}
      <ellipse cx="48" cy="60.5" rx="14.5" ry="9" fill="#1e293b" fillOpacity="0.65" />

      {/* Subtle feline tabby / circuit forehead stripes */}
      <path
        d="M48 25V31M42.5 26.5L44.5 31.5M53.5 26.5L51.5 31.5"
        stroke={rimColor}
        strokeOpacity="0.45"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {/* Delicate Whiskers (3 per cheek) */}
      <path
        d="M8 48.5Q15 47.5 22.5 50M7 54Q15 53.5 22.5 54.5M9 59.5Q16 58.5 23 58"
        stroke={rimColor}
        strokeOpacity="0.6"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <path
        d="M88 48.5Q81 47.5 73.5 50M89 54Q81 53.5 73.5 54.5M87 59.5Q80 58.5 73 58"
        stroke={rimColor}
        strokeOpacity="0.6"
        strokeWidth="1.35"
        strokeLinecap="round"
      />

      {/* Left Eye: Expressive Feline Eye */}
      {isSleeping ? (
        <path
          d="M27.5 49Q34 53.5 40.5 49"
          stroke={glowColor}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : (
        <g>
          <ellipse
            cx="34"
            cy="48"
            rx="7"
            ry={isAlert ? '7.5' : '7'}
            fill="#020617"
            stroke={rimColor}
            strokeOpacity="0.85"
            strokeWidth="1.6"
          />
          <ellipse
            cx="34"
            cy="48"
            rx="4.8"
            ry={isAlert ? '5.4' : '5'}
            fill={glowColor}
            fillOpacity={isScanning ? '0.95' : '0.85'}
            className={isScanning ? 'arch-mascot-aperture' : undefined}
          />
          {/* Feline pupil + bright catchlights */}
          <ellipse cx="34" cy="48.2" rx={isAlert ? '1.7' : '2.1'} ry="3.6" fill="#020617" />
          <circle cx="32.2" cy="45.8" r="1.7" fill="#f0f9ff" />
          <circle cx="36" cy="50.2" r="0.8" fill="#e0f2fe" />
          {isAlert && (
            <path
              d="M26.5 39.5L40.5 42.5"
              stroke="#fbbf24"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          )}
        </g>
      )}

      {/* Right Eye: Sleek Camera-Aperture Lens Eye (ArchLens Signature) */}
      <circle
        cx="61"
        cy="48"
        r="11.2"
        fill="#020617"
        stroke={rimColor}
        strokeOpacity="0.9"
        strokeWidth="1.8"
      />
      <circle
        cx="61"
        cy="48"
        r="8.4"
        fill="#082f49"
        stroke={glowColor}
        strokeOpacity="0.7"
        strokeWidth="1.1"
      />
      {/* Aperture iris octagon */}
      <path
        d="M61 40.5L65.8 43.3L68 48L65.8 52.7L61 55.5L56.2 52.7L54 48L56.2 43.3Z"
        fill="#0c1e38"
        stroke={rimColor}
        strokeOpacity="0.65"
        strokeWidth="1"
      />
      {isSleeping ? (
        <path
          d="M54.5 49Q61 53.5 67.5 49"
          stroke={glowColor}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : (
        <g className={isScanning ? 'arch-mascot-aperture' : undefined}>
          <circle cx="61" cy="48" r="4.4" fill={glowColor} fillOpacity="0.32" />
          <circle cx="61" cy="48" r="2.9" fill={glowColor} />
          <circle cx="59.4" cy="46.2" r="1.4" fill="#ecfeff" />
        </g>
      )}

      {/* Cute Inverted-Triangle Cat Nose */}
      <path
        d="M45.2 56.8Q48 55.8 50.8 56.8Q49.4 59.8 48 60.4Q46.6 59.8 45.2 56.8Z"
        fill={noseColor}
      />

      {/* Curved Cat Smile ("w") */}
      <path
        d="M48 60.3V62.8M41.5 62.5Q44.8 66.5 48 62.8Q51.2 66.5 54.5 62.5"
        stroke="#94a3b8"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Collar & Blueprint Tag */}
      <path
        d="M34 74.5Q48 77.5 62 74.5"
        stroke={rimColor}
        strokeOpacity="0.5"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M48 76.5L51 80L48 83.5L45 80Z"
        fill="#0f172a"
        stroke={glowColor}
        strokeOpacity="0.85"
        strokeWidth="1.3"
      />
    </svg>
  );
};
