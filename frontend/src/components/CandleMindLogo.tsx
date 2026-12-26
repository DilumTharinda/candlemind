import { useId } from "react";

interface CandleFlameIconProps {
  width?: number;
  height?: number;
  className?: string;
}

export function CandleFlameIcon({
  width = 30,
  height = 36,
  className = "",
}: CandleFlameIconProps) {
  const uid = useId().replace(/:/g, "");
  const haloId = `cm-halo-${uid}`;
  const outerFlameId = `cm-outer-${uid}`;
  const innerFlameId = `cm-inner-${uid}`;
  const waxId = `cm-wax-${uid}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 28 34"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 overflow-visible ${className}`}
    >
      <defs>
        <radialGradient id={haloId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FCD34D" stopOpacity="0.6" />
          <stop offset="55%" stopColor="#F59E0B" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={outerFlameId} x1="0.5" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="45%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
        <linearGradient id={innerFlameId} x1="0.5" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#FEF3C7" />
          <stop offset="100%" stopColor="#FBBF24" />
        </linearGradient>
        <linearGradient id={waxId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#B45309" />
          <stop offset="32%" stopColor="#FBBF24" />
          <stop offset="68%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#92400E" />
        </linearGradient>
      </defs>

      {/* Ambient ember glow halo behind the flame */}
      <circle
        cx="14"
        cy="9"
        r="8.5"
        fill={`url(#${haloId})`}
        className="cm-flame-halo"
      />

      {/* Animated outer fire flame */}
      <path
        d="M14 1.2C14.9 4.1 19 6.6 19 10.6C19 13.6 16.8 15.6 14 15.6C11.2 15.6 9 13.6 9 10.6C9 6.6 13.1 4.1 14 1.2Z"
        fill={`url(#${outerFlameId})`}
        className="cm-flame-outer"
      />

      {/* Animated bright inner flame core */}
      <path
        d="M14 6.2C14.6 8 16.4 9.2 16.4 11.4C16.4 13 15.3 14.3 14 14.3C12.7 14.3 11.6 13 11.6 11.4C11.6 9.2 13.4 8 14 6.2Z"
        fill={`url(#${innerFlameId})`}
        className="cm-flame-inner"
      />

      {/* Wick thread connecting candle wax to flame */}
      <path
        d="M14 13.5C13.7 15.1 14.2 16.1 14 17.8"
        stroke="#451A03"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <circle cx="14" cy="14" r="0.9" fill="#FDE68A" />

      {/* Real wax candle pillar (steady base) */}
      <rect
        x="8.2"
        y="17.2"
        width="11.6"
        height="14.6"
        rx="2.2"
        fill={`url(#${waxId})`}
      />

      {/* Candle top wax rim & subtle highlight */}
      <ellipse cx="14" cy="17.6" rx="5.8" ry="1.45" fill="#FDE68A" fillOpacity="0.88" />
      <ellipse cx="14" cy="17.6" rx="3.4" ry="0.7" fill="#F59E0B" fillOpacity="0.55" />

      {/* Melted wax drip */}
      <path
        d="M10.2 18.3V22.4C10.2 23.1 10.7 23.6 11.2 23.6C11.7 23.6 12.2 23.1 12.2 22.4V18.6Z"
        fill="#FEF3C7"
        fillOpacity="0.45"
      />
      <path
        d="M16.1 18.4V20.6C16.1 21.1 16.5 21.5 16.9 21.5C17.3 21.5 17.7 21.1 17.7 20.6V18.5Z"
        fill="#FEF3C7"
        fillOpacity="0.3"
      />

      {/* Subtle base shadow line */}
      <rect
        x="7"
        y="31.2"
        width="14"
        height="1.4"
        rx="0.7"
        fill="#F59E0B"
        fillOpacity="0.22"
      />
    </svg>
  );
}

interface CandleMindLogoProps {
  compact?: boolean;
  alignWithSidebar?: boolean;
}

export function CandleMindLogo({
  compact = false,
  alignWithSidebar = false,
}: CandleMindLogoProps) {
  const icon = <CandleFlameIcon width={30} height={36} />;

  if (alignWithSidebar) {
    return (
      <span className="inline-flex select-none items-center gap-2 md:gap-0">
        <span className="inline-flex shrink-0 items-center justify-center md:w-16">
          {icon}
        </span>
        {!compact && (
          <span className="text-sm font-bold tracking-[0.14em] text-ink md:-ml-1.5">
            CANDLEMIND
          </span>
        )}
      </span>
    );
  }

  return (
    <span className="inline-flex select-none items-center gap-2">
      {icon}
      {!compact && (
        <span className="text-sm font-bold tracking-[0.14em] text-ink">
          CANDLEMIND
        </span>
      )}
    </span>
  );
}
