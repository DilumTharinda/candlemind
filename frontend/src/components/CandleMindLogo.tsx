interface CandleMindLogoProps {
  compact?: boolean;
}

export function CandleMindLogo({ compact = false }: CandleMindLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width="20"
        height="22"
        viewBox="0 0 20 22"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M4 2H16L10 20L4 2Z" fill="rgb(var(--accent))" />
        <rect
          x="9"
          y="0"
          width="2"
          height="3"
          rx="1"
          fill="rgb(var(--accent))"
          opacity="0.7"
        />
      </svg>
      {!compact && (
        <span className="text-sm font-bold tracking-[0.14em] text-ink">
          CANDLEMIND
        </span>
      )}
    </span>
  );
}
