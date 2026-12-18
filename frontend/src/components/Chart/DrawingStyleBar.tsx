import {
  DRAWING_COLOR_PRESETS,
  type DrawingLineStyle,
  type DrawingStyle,
} from "./chartConstants";

interface DrawingStyleBarProps {
  label: string;
  style: DrawingStyle;
  onChange: (next: DrawingStyle) => void;
  onOpenSettings?: () => void;
  onDelete?: () => void;
}

export function DrawingStyleBar({
  label,
  style,
  onChange,
  onOpenSettings,
  onDelete,
}: DrawingStyleBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand/40 bg-surface px-3 py-1.5 text-xs shadow-md">
      <span className="font-semibold text-brand-text">{label}:</span>

      {/* Color Swatches + Custom Color */}
      <div className="flex items-center gap-1">
        {DRAWING_COLOR_PRESETS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange({ ...style, color: c })}
            style={{ backgroundColor: c }}
            title={`Color ${c}`}
            className={`h-4 w-4 rounded-full border transition ${
              style.color === c
                ? "scale-110 border-white ring-1 ring-brand"
                : "border-transparent opacity-80 hover:opacity-100"
            }`}
          />
        ))}
        <input
          type="color"
          value={style.color}
          onChange={(e) => onChange({ ...style, color: e.target.value })}
          title="Custom color"
          className="ml-0.5 h-5 w-6 cursor-pointer rounded border border-subtle bg-transparent"
        />
      </div>

      <span className="h-4 w-px bg-subtle" />

      {/* Line Width */}
      <div className="flex items-center gap-0.5">
        {[1, 2, 3, 4].map((w) => (
          <button
            key={w}
            type="button"
            onClick={() => onChange({ ...style, lineWidth: w })}
            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
              style.lineWidth === w
                ? "bg-brand/20 text-brand-text"
                : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
            }`}
          >
            {w}px
          </button>
        ))}
      </div>

      <span className="h-4 w-px bg-subtle" />

      {/* Line Style */}
      <div className="flex items-center gap-0.5">
        {(["solid", "dashed", "dotted"] as DrawingLineStyle[]).map((ls) => (
          <button
            key={ls}
            type="button"
            onClick={() => onChange({ ...style, lineStyle: ls })}
            className={`rounded px-1.5 py-0.5 text-[11px] capitalize ${
              style.lineStyle === ls
                ? "bg-brand/20 font-semibold text-brand-text"
                : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
            }`}
          >
            {ls}
          </button>
        ))}
      </div>

      {onOpenSettings && (
        <>
          <span className="h-4 w-px bg-subtle" />
          <button
            type="button"
            onClick={onOpenSettings}
            title="Open TradingView Style / Text / Coordinates / Visibility Settings"
            className="rounded border border-subtle bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-ink hover:border-brand/60"
          >
            ⚙ Settings
          </button>
        </>
      )}

      {onDelete && (
        <>
          <span className="h-4 w-px bg-subtle" />
          <button
            type="button"
            onClick={onDelete}
            className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/20"
          >
            Delete
          </button>
        </>
      )}
    </div>
  );
}
