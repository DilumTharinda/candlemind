interface CandlestickGraphicProps {
  compact?: boolean;
}

const CANDLE_PATTERN = [
  { x: 7, wickTop: 118, bodyTop: 142, bodyH: 48, wickBottom: 208 },
  { x: 43, wickTop: 84, bodyTop: 110, bodyH: 54, wickBottom: 184 },
  { x: 79, wickTop: 46, bodyTop: 72, bodyH: 62, wickBottom: 158 },
  { x: 115, wickTop: 70, bodyTop: 96, bodyH: 48, wickBottom: 168 },
  { x: 151, wickTop: 28, bodyTop: 54, bodyH: 68, wickBottom: 146 },
  { x: 187, wickTop: 10, bodyTop: 34, bodyH: 72, wickBottom: 128 },
  { x: 223, wickTop: 40, bodyTop: 66, bodyH: 56, wickBottom: 148 },
  { x: 259, wickTop: 68, bodyTop: 94, bodyH: 52, wickBottom: 172 },
  { x: 295, wickTop: 44, bodyTop: 70, bodyH: 60, wickBottom: 154 },
  { x: 331, wickTop: 92, bodyTop: 118, bodyH: 50, wickBottom: 192 },
];

const PATTERN_WIDTH = 360;
const REPEATS = [0, 1, 2, 3];

export function CandlestickGraphic({
  compact = false,
}: CandlestickGraphicProps) {
  const heightClass = compact ? "h-[140px]" : "h-[220px]";

  return (
    <div
      className={`candle-edge-mask w-full overflow-hidden opacity-50 dark:opacity-25 ${heightClass}`}
      aria-hidden="true"
    >
      <div className="animate-candle-rtl flex h-full w-max">
        {REPEATS.map((repeatIdx) => (
          <svg
            key={repeatIdx}
            width={PATTERN_WIDTH}
            height="100%"
            viewBox={`0 0 ${PATTERN_WIDTH} 220`}
            preserveAspectRatio="none"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="h-full shrink-0"
          >
            {CANDLE_PATTERN.map((c) => (
              <g key={c.x}>
                <line
                  x1={c.x + 11}
                  y1={c.wickTop}
                  x2={c.x + 11}
                  y2={c.wickBottom}
                  stroke="rgb(var(--accent))"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <rect
                  x={c.x}
                  y={c.bodyTop}
                  width="22"
                  height={c.bodyH}
                  rx="3.5"
                  fill="rgb(var(--accent))"
                  fillOpacity="0.45"
                />
              </g>
            ))}
          </svg>
        ))}
      </div>
    </div>
  );
}
