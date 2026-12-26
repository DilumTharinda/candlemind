interface CandleMindLogoProps {
  compact?: boolean;
  alignWithSidebar?: boolean;
}

export function CandleMindLogo({
  compact = false,
  alignWithSidebar = false,
}: CandleMindLogoProps) {
  const icon = (
    <svg
      width="32"
      height="35"
      viewBox="0 0 20 22"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="cm-logo-3d shrink-0"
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
  );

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
