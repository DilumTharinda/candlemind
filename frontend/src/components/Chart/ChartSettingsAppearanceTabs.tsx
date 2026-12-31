import {
  CHART_PRECISION_OPTIONS,
  CHART_TIMEZONE_OPTIONS,
  DEFAULT_CHART_APPEARANCE,
  type ChartAppearance,
  type ChartAuxLineMode,
  type ChartPrecisionOption,
  type ChartPriceLineMode,
  type ChartVisibilityMode,
} from "./chartConstants";
import { ChartColorPicker } from "./ChartColorPicker";

function TabHeader({
  title,
  onReset,
}: {
  title: string;
  onReset: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 pb-1">
      <div className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
        {title}
      </div>
      <button
        type="button"
        onClick={onReset}
        className="rounded-md border border-subtle bg-surface px-2.5 py-1 text-[10px] font-semibold text-ink-secondary transition hover:border-brand/60 hover:text-ink"
      >
        Reset to Default
      </button>
    </div>
  );
}

function SectionLabel({ children }: { children: string }) {
  return (
    <div className="pt-2 text-[10px] font-bold uppercase tracking-wider text-ink-muted first:pt-0">
      {children}
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
  indent = false,
  trailing,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  indent?: boolean;
  trailing?: React.ReactNode;
}) {
  return (
    <div
      className={`flex min-h-[30px] items-center justify-between gap-3 ${
        indent ? "pl-6" : ""
      }`}
    >
      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-brand"
        />
        <span className="min-w-0">
          <span className="block text-xs font-medium text-ink">{label}</span>
          {hint && (
            <span className="block text-[10px] leading-snug text-ink-muted">
              {hint}
            </span>
          )}
        </span>
      </label>
      {trailing && (
        <div className="flex shrink-0 items-center gap-1.5">{trailing}</div>
      )}
    </div>
  );
}

function SelectRow<T extends string | number>({
  label,
  value,
  options,
  onChange,
  trailing,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[30px] flex-wrap items-center justify-between gap-2">
      <span className="text-xs font-medium text-ink">{label}</span>
      <div className="flex items-center gap-1.5">
        <select
          value={String(value)}
          onChange={(e) => {
            const raw = e.target.value;
            const match = options.find((o) => String(o.value) === raw);
            if (match) onChange(match.value);
          }}
          className="h-7 rounded-md border border-subtle bg-surface px-2.5 text-[11px] font-medium text-ink focus:border-brand focus:outline-none"
        >
          {options.map((o) => (
            <option key={String(o.value)} value={String(o.value)}>
              {o.label}
            </option>
          ))}
        </select>
        {trailing}
      </div>
    </div>
  );
}

const VISIBILITY_OPTIONS: Array<{ value: ChartVisibilityMode; label: string }> = [
  { value: "always", label: "Always visible" },
  { value: "hover", label: "Visible on mouse over" },
  { value: "hidden", label: "Always invisible" },
];

const AUX_LINE_OPTIONS: Array<{ value: ChartAuxLineMode; label: string }> = [
  { value: "hidden", label: "Hidden" },
  { value: "value_line", label: "Value, line" },
  { value: "line", label: "Line" },
];

const SYMBOL_LINE_OPTIONS: Array<{ value: ChartPriceLineMode; label: string }> = [
  { value: "value_line", label: "Value, line" },
  { value: "value", label: "Value" },
  { value: "line", label: "Line" },
  { value: "hidden", label: "Hidden" },
];

interface TabProps {
  appearance: ChartAppearance;
  onPatch: (patch: Partial<ChartAppearance>) => void;
}

export function SymbolTab({ appearance, onPatch }: TabProps) {
  return (
    <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/35 p-3.5 sm:p-4">
      <TabHeader
        title="Candles"
        onReset={() =>
          onPatch({
            colorBarsByPrevClose: DEFAULT_CHART_APPEARANCE.colorBarsByPrevClose,
            showBody: DEFAULT_CHART_APPEARANCE.showBody,
            upColor: DEFAULT_CHART_APPEARANCE.upColor,
            downColor: DEFAULT_CHART_APPEARANCE.downColor,
            showBorders: DEFAULT_CHART_APPEARANCE.showBorders,
            borderUpColor: DEFAULT_CHART_APPEARANCE.borderUpColor,
            borderDownColor: DEFAULT_CHART_APPEARANCE.borderDownColor,
            showWick: DEFAULT_CHART_APPEARANCE.showWick,
            wickUpColor: DEFAULT_CHART_APPEARANCE.wickUpColor,
            wickDownColor: DEFAULT_CHART_APPEARANCE.wickDownColor,
            precision: DEFAULT_CHART_APPEARANCE.precision,
            timezone: DEFAULT_CHART_APPEARANCE.timezone,
          })
        }
      />

      <ToggleRow
        label="Color bars based on previous close"
        checked={appearance.colorBarsByPrevClose}
        onChange={(v) => onPatch({ colorBarsByPrevClose: v })}
      />

      <ToggleRow
        label="Body"
        checked={appearance.showBody}
        onChange={(v) => onPatch({ showBody: v })}
        trailing={
          <>
            <ChartColorPicker
              title="Bullish body color & opacity"
              value={appearance.upColor}
              fallback="#10b981"
              onChange={(c) => onPatch({ upColor: c })}
            />
            <ChartColorPicker
              title="Bearish body color & opacity"
              value={appearance.downColor}
              fallback="#ef4444"
              onChange={(c) => onPatch({ downColor: c })}
            />
          </>
        }
      />

      <ToggleRow
        label="Borders"
        checked={appearance.showBorders}
        onChange={(v) => onPatch({ showBorders: v })}
        trailing={
          <>
            <ChartColorPicker
              title="Bullish border color & opacity"
              value={appearance.borderUpColor}
              fallback={appearance.upColor}
              onChange={(c) => onPatch({ borderUpColor: c })}
            />
            <ChartColorPicker
              title="Bearish border color & opacity"
              value={appearance.borderDownColor}
              fallback={appearance.downColor}
              onChange={(c) => onPatch({ borderDownColor: c })}
            />
          </>
        }
      />

      <ToggleRow
        label="Wick"
        checked={appearance.showWick}
        onChange={(v) => onPatch({ showWick: v })}
        trailing={
          <>
            <ChartColorPicker
              title="Bullish wick color & opacity"
              value={appearance.wickUpColor}
              fallback={appearance.upColor}
              onChange={(c) => onPatch({ wickUpColor: c })}
            />
            <ChartColorPicker
              title="Bearish wick color & opacity"
              value={appearance.wickDownColor}
              fallback={appearance.downColor}
              onChange={(c) => onPatch({ wickDownColor: c })}
            />
          </>
        }
      />

      <div className="space-y-2.5 border-t border-subtle/70 pt-3">
        <SectionLabel>Data Modification</SectionLabel>
        <SelectRow<ChartPrecisionOption>
          label="Precision"
          value={appearance.precision}
          options={CHART_PRECISION_OPTIONS}
          onChange={(v) => onPatch({ precision: v })}
        />
        <SelectRow<string>
          label="Timezone"
          value={appearance.timezone}
          options={CHART_TIMEZONE_OPTIONS}
          onChange={(v) => onPatch({ timezone: v })}
        />
      </div>
    </div>
  );
}

export function StatusLineTab({ appearance, onPatch }: TabProps) {
  return (
    <div className="space-y-2.5 rounded-xl border border-subtle bg-surface-muted/35 p-3.5 sm:p-4">
      <TabHeader
        title="Instrument"
        onReset={() =>
          onPatch({
            statusShowLogo: DEFAULT_CHART_APPEARANCE.statusShowLogo,
            statusShowTitle: DEFAULT_CHART_APPEARANCE.statusShowTitle,
            statusTitleMode: DEFAULT_CHART_APPEARANCE.statusTitleMode,
            statusShowOpenMarket: DEFAULT_CHART_APPEARANCE.statusShowOpenMarket,
            statusShowOhlc: DEFAULT_CHART_APPEARANCE.statusShowOhlc,
            statusShowBarChange: DEFAULT_CHART_APPEARANCE.statusShowBarChange,
            statusShowVolume: DEFAULT_CHART_APPEARANCE.statusShowVolume,
            statusShowLastDayChange:
              DEFAULT_CHART_APPEARANCE.statusShowLastDayChange,
            statusShowIndicatorTitles:
              DEFAULT_CHART_APPEARANCE.statusShowIndicatorTitles,
            statusShowIndicatorInputs:
              DEFAULT_CHART_APPEARANCE.statusShowIndicatorInputs,
            statusShowIndicatorValues:
              DEFAULT_CHART_APPEARANCE.statusShowIndicatorValues,
            statusShowBackground: DEFAULT_CHART_APPEARANCE.statusShowBackground,
            statusBackgroundOpacity:
              DEFAULT_CHART_APPEARANCE.statusBackgroundOpacity,
          })
        }
      />
      <ToggleRow
        label="Logo"
        checked={appearance.statusShowLogo}
        onChange={(v) => onPatch({ statusShowLogo: v })}
      />
      <ToggleRow
        label="Title"
        checked={appearance.statusShowTitle}
        onChange={(v) => onPatch({ statusShowTitle: v })}
        trailing={
          <select
            value={appearance.statusTitleMode}
            onChange={(e) =>
              onPatch({
                statusTitleMode: e.target.value as
                  | "ticker"
                  | "name"
                  | "description",
              })
            }
            className="h-7 rounded-md border border-subtle bg-surface px-2 text-[11px] font-medium text-ink focus:border-brand focus:outline-none"
          >
            <option value="ticker">Ticker</option>
            <option value="name">Name</option>
            <option value="description">Description</option>
          </select>
        }
      />
      <ToggleRow
        label="Open market status"
        checked={appearance.statusShowOpenMarket}
        onChange={(v) => onPatch({ statusShowOpenMarket: v })}
      />
      <ToggleRow
        label="Chart values (OHLC)"
        checked={appearance.statusShowOhlc}
        onChange={(v) => onPatch({ statusShowOhlc: v })}
      />
      <ToggleRow
        label="Bar change values"
        checked={appearance.statusShowBarChange}
        onChange={(v) => onPatch({ statusShowBarChange: v })}
      />
      <ToggleRow
        label="Volume"
        checked={appearance.statusShowVolume}
        onChange={(v) => onPatch({ statusShowVolume: v })}
      />
      <ToggleRow
        label="Last day change values"
        checked={appearance.statusShowLastDayChange}
        onChange={(v) => onPatch({ statusShowLastDayChange: v })}
      />

      <div className="space-y-2.5 border-t border-subtle/70 pt-3">
        <SectionLabel>Indicators</SectionLabel>
        <ToggleRow
          label="Titles"
          checked={appearance.statusShowIndicatorTitles}
          onChange={(v) => onPatch({ statusShowIndicatorTitles: v })}
        />
        <ToggleRow
          label="Inputs"
          indent
          checked={appearance.statusShowIndicatorInputs}
          onChange={(v) => onPatch({ statusShowIndicatorInputs: v })}
        />
        <ToggleRow
          label="Values"
          checked={appearance.statusShowIndicatorValues}
          onChange={(v) => onPatch({ statusShowIndicatorValues: v })}
        />
      </div>

      <div className="border-t border-subtle/70 pt-3">
        <ToggleRow
          label="Background"
          checked={appearance.statusShowBackground}
          onChange={(v) => onPatch({ statusShowBackground: v })}
          trailing={
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={appearance.statusBackgroundOpacity}
                disabled={!appearance.statusShowBackground}
                onChange={(e) =>
                  onPatch({ statusBackgroundOpacity: Number(e.target.value) })
                }
                className="w-24 accent-brand disabled:opacity-40"
              />
              <span className="w-8 text-right font-mono text-[10px] text-ink-muted">
                {appearance.statusBackgroundOpacity}%
              </span>
            </div>
          }
        />
      </div>
    </div>
  );
}

export function ScalesAndLinesTab({ appearance, onPatch }: TabProps) {
  return (
    <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/35 p-3.5 sm:p-4">
      <TabHeader
        title="Price Scale"
        onReset={() =>
          onPatch({
            currencyUnitMode: DEFAULT_CHART_APPEARANCE.currencyUnitMode,
            scaleModesVisibility: DEFAULT_CHART_APPEARANCE.scaleModesVisibility,
            lockPriceToBarRatio: DEFAULT_CHART_APPEARANCE.lockPriceToBarRatio,
            priceToBarRatio: DEFAULT_CHART_APPEARANCE.priceToBarRatio,
            priceScalePosition: DEFAULT_CHART_APPEARANCE.priceScalePosition,
            noOverlappingLabels: DEFAULT_CHART_APPEARANCE.noOverlappingLabels,
            showPlusButton: DEFAULT_CHART_APPEARANCE.showPlusButton,
            showCountdown: DEFAULT_CHART_APPEARANCE.showCountdown,
            symbolLineMode: DEFAULT_CHART_APPEARANCE.symbolLineMode,
            symbolLineColor: DEFAULT_CHART_APPEARANCE.symbolLineColor,
            symbolLineStyle: DEFAULT_CHART_APPEARANCE.symbolLineStyle,
            prevDayCloseMode: DEFAULT_CHART_APPEARANCE.prevDayCloseMode,
            prevDayCloseColor: DEFAULT_CHART_APPEARANCE.prevDayCloseColor,
            showIndicatorScaleValues:
              DEFAULT_CHART_APPEARANCE.showIndicatorScaleValues,
            highLowMode: DEFAULT_CHART_APPEARANCE.highLowMode,
            highLineColor: DEFAULT_CHART_APPEARANCE.highLineColor,
            lowLineColor: DEFAULT_CHART_APPEARANCE.lowLineColor,
            bidAskMode: DEFAULT_CHART_APPEARANCE.bidAskMode,
            bidColor: DEFAULT_CHART_APPEARANCE.bidColor,
            askColor: DEFAULT_CHART_APPEARANCE.askColor,
          })
        }
      />
      <SelectRow<ChartVisibilityMode>
        label="Currency and Unit"
        value={appearance.currencyUnitMode}
        options={VISIBILITY_OPTIONS}
        onChange={(v) => onPatch({ currencyUnitMode: v })}
      />
      <SelectRow<ChartVisibilityMode>
        label="Scale modes (A and L)"
        value={appearance.scaleModesVisibility}
        options={VISIBILITY_OPTIONS}
        onChange={(v) => onPatch({ scaleModesVisibility: v })}
      />
      <ToggleRow
        label="Lock price to bar ratio"
        checked={appearance.lockPriceToBarRatio}
        onChange={(v) => onPatch({ lockPriceToBarRatio: v })}
        trailing={
          <input
            type="number"
            step="0.001"
            min="0.0001"
            disabled={!appearance.lockPriceToBarRatio}
            value={appearance.priceToBarRatio}
            onChange={(e) => {
              const num = Number(e.target.value);
              if (Number.isFinite(num) && num > 0) {
                onPatch({ priceToBarRatio: num });
              }
            }}
            className="h-7 w-24 rounded-md border border-subtle bg-surface px-2 font-mono text-[11px] text-ink focus:border-brand focus:outline-none disabled:opacity-40"
          />
        }
      />
      <SelectRow<"right" | "left">
        label="Scales placement"
        value={appearance.priceScalePosition}
        options={[
          { value: "right", label: "Auto (Right)" },
          { value: "left", label: "Left" },
        ]}
        onChange={(v) => onPatch({ priceScalePosition: v })}
      />

      <div className="space-y-2.5 border-t border-subtle/70 pt-3">
        <SectionLabel>Price Labels &amp; Lines</SectionLabel>
        <ToggleRow
          label="No overlapping labels"
          checked={appearance.noOverlappingLabels}
          onChange={(v) => onPatch({ noOverlappingLabels: v })}
        />
        <ToggleRow
          label="Plus button"
          hint="Quick-add a price alert directly from the price scale on hover"
          checked={appearance.showPlusButton}
          onChange={(v) => onPatch({ showPlusButton: v })}
        />
        <ToggleRow
          label="Countdown to bar close"
          checked={appearance.showCountdown}
          onChange={(v) => onPatch({ showCountdown: v })}
        />

        <SelectRow<ChartPriceLineMode>
          label="Symbol"
          value={appearance.symbolLineMode}
          options={SYMBOL_LINE_OPTIONS}
          onChange={(v) => onPatch({ symbolLineMode: v })}
          trailing={
            <ChartColorPicker
              title="Symbol last price line color, opacity & style"
              value={appearance.symbolLineColor}
              fallback={appearance.upColor}
              onChange={(c) => onPatch({ symbolLineColor: c })}
              lineStyle={appearance.symbolLineStyle}
              onChangeLineStyle={(s) => onPatch({ symbolLineStyle: s })}
            />
          }
        />

        <SelectRow<ChartAuxLineMode>
          label="Previous day close"
          value={appearance.prevDayCloseMode}
          options={AUX_LINE_OPTIONS}
          onChange={(v) => onPatch({ prevDayCloseMode: v })}
          trailing={
            <ChartColorPicker
              title="Previous day close color & opacity"
              value={appearance.prevDayCloseColor}
              fallback="#64748b"
              onChange={(c) => onPatch({ prevDayCloseColor: c })}
            />
          }
        />

        <ToggleRow
          label="Indicators and financials scale values"
          checked={appearance.showIndicatorScaleValues}
          onChange={(v) => onPatch({ showIndicatorScaleValues: v })}
        />

        <SelectRow<ChartAuxLineMode>
          label="High and low"
          value={appearance.highLowMode}
          options={AUX_LINE_OPTIONS}
          onChange={(v) => onPatch({ highLowMode: v })}
          trailing={
            <>
              <ChartColorPicker
                title="High line color & opacity"
                value={appearance.highLineColor}
                fallback="#10b981"
                onChange={(c) => onPatch({ highLineColor: c })}
              />
              <ChartColorPicker
                title="Low line color & opacity"
                value={appearance.lowLineColor}
                fallback="#ef4444"
                onChange={(c) => onPatch({ lowLineColor: c })}
              />
            </>
          }
        />

        <SelectRow<ChartAuxLineMode>
          label="Bid and ask"
          value={appearance.bidAskMode}
          options={AUX_LINE_OPTIONS}
          onChange={(v) => onPatch({ bidAskMode: v })}
          trailing={
            <>
              <ChartColorPicker
                title="Bid color & opacity"
                value={appearance.bidColor}
                fallback="#3b82f6"
                onChange={(c) => onPatch({ bidColor: c })}
              />
              <ChartColorPicker
                title="Ask color & opacity"
                value={appearance.askColor}
                fallback="#ef4444"
                onChange={(c) => onPatch({ askColor: c })}
              />
            </>
          }
        />
      </div>
    </div>
  );
}

export function CanvasTab({ appearance, onPatch }: TabProps) {
  return (
    <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/35 p-3.5 sm:p-4">
      <TabHeader
        title="Chart Basic Styles"
        onReset={() =>
          onPatch({
            backgroundType: DEFAULT_CHART_APPEARANCE.backgroundType,
            backgroundColor: DEFAULT_CHART_APPEARANCE.backgroundColor,
            backgroundColor2: DEFAULT_CHART_APPEARANCE.backgroundColor2,
            showGrid: DEFAULT_CHART_APPEARANCE.showGrid,
            showVertGrid: DEFAULT_CHART_APPEARANCE.showVertGrid,
            vertGridColor: DEFAULT_CHART_APPEARANCE.vertGridColor,
            vertGridStyle: DEFAULT_CHART_APPEARANCE.vertGridStyle,
            showHorzGrid: DEFAULT_CHART_APPEARANCE.showHorzGrid,
            horzGridColor: DEFAULT_CHART_APPEARANCE.horzGridColor,
            horzGridStyle: DEFAULT_CHART_APPEARANCE.horzGridStyle,
            paneSeparatorColor: DEFAULT_CHART_APPEARANCE.paneSeparatorColor,
            crosshairColor: DEFAULT_CHART_APPEARANCE.crosshairColor,
            crosshairStyle: DEFAULT_CHART_APPEARANCE.crosshairStyle,
            crosshairMagnet: DEFAULT_CHART_APPEARANCE.crosshairMagnet,
            watermarkMode: DEFAULT_CHART_APPEARANCE.watermarkMode,
            watermarkColor: DEFAULT_CHART_APPEARANCE.watermarkColor,
            scaleTextColor: DEFAULT_CHART_APPEARANCE.scaleTextColor,
            scaleFontSize: DEFAULT_CHART_APPEARANCE.scaleFontSize,
            scaleLinesColor: DEFAULT_CHART_APPEARANCE.scaleLinesColor,
            navigationButtonsVisibility:
              DEFAULT_CHART_APPEARANCE.navigationButtonsVisibility,
            paneButtonsVisibility:
              DEFAULT_CHART_APPEARANCE.paneButtonsVisibility,
            marginTop: DEFAULT_CHART_APPEARANCE.marginTop,
            marginBottom: DEFAULT_CHART_APPEARANCE.marginBottom,
            marginRight: DEFAULT_CHART_APPEARANCE.marginRight,
          })
        }
      />

      <SelectRow<"auto" | "solid" | "gradient">
        label="Background"
        value={appearance.backgroundType}
        options={[
          { value: "auto", label: "Theme Default" },
          { value: "solid", label: "Solid" },
          { value: "gradient", label: "Gradient" },
        ]}
        onChange={(v) => onPatch({ backgroundType: v })}
        trailing={
          appearance.backgroundType !== "auto" ? (
            <>
              <ChartColorPicker
                title="Background color & opacity"
                value={appearance.backgroundColor}
                fallback="#0f1623"
                onChange={(c) => onPatch({ backgroundColor: c })}
              />
              {appearance.backgroundType === "gradient" && (
                <ChartColorPicker
                  title="Gradient bottom color & opacity"
                  value={appearance.backgroundColor2}
                  fallback="#182235"
                  onChange={(c) => onPatch({ backgroundColor2: c })}
                />
              )}
            </>
          ) : undefined
        }
      />

      <ToggleRow
        label="Vertical grid lines"
        checked={appearance.showVertGrid}
        onChange={(v) =>
          onPatch({
            showVertGrid: v,
            showGrid: v || appearance.showHorzGrid,
          })
        }
        trailing={
          <ChartColorPicker
            title="Vertical grid color, opacity & style"
            value={appearance.vertGridColor}
            fallback="rgba(148, 163, 184, 0.14)"
            onChange={(c) => onPatch({ vertGridColor: c })}
            lineStyle={appearance.vertGridStyle}
            onChangeLineStyle={(s) => onPatch({ vertGridStyle: s })}
          />
        }
      />

      <ToggleRow
        label="Horizontal grid lines"
        checked={appearance.showHorzGrid}
        onChange={(v) =>
          onPatch({
            showHorzGrid: v,
            showGrid: v || appearance.showVertGrid,
          })
        }
        trailing={
          <ChartColorPicker
            title="Horizontal grid color, opacity & style"
            value={appearance.horzGridColor}
            fallback="rgba(148, 163, 184, 0.14)"
            onChange={(c) => onPatch({ horzGridColor: c })}
            lineStyle={appearance.horzGridStyle}
            onChangeLineStyle={(s) => onPatch({ horzGridStyle: s })}
          />
        }
      />

      <div className="flex min-h-[30px] items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink">Pane separators</span>
        <ChartColorPicker
          title="Pane separator color & opacity"
          value={appearance.paneSeparatorColor}
          fallback="#334155"
          onChange={(c) => onPatch({ paneSeparatorColor: c })}
        />
      </div>

      <div className="flex min-h-[30px] items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink">Cursor lines</span>
        <ChartColorPicker
          title="Crosshair color, opacity & style"
          value={appearance.crosshairColor}
          fallback="#64748b"
          onChange={(c) => onPatch({ crosshairColor: c })}
          lineStyle={appearance.crosshairStyle}
          onChangeLineStyle={(s) => onPatch({ crosshairStyle: s })}
        />
      </div>

      <ToggleRow
        label="Crosshair magnet (snap to OHLC)"
        checked={appearance.crosshairMagnet}
        onChange={(v) => onPatch({ crosshairMagnet: v })}
      />

      <SelectRow<"hidden" | "symbol_tf" | "symbol">
        label="Watermark"
        value={appearance.watermarkMode}
        options={[
          { value: "hidden", label: "Hidden" },
          { value: "symbol_tf", label: "Symbol & Timeframe" },
          { value: "symbol", label: "Symbol Only" },
        ]}
        onChange={(v) => onPatch({ watermarkMode: v })}
        trailing={
          <ChartColorPicker
            title="Watermark color & opacity"
            value={appearance.watermarkColor}
            fallback="#94a3b8"
            onChange={(c) => onPatch({ watermarkColor: c })}
          />
        }
      />

      <div className="space-y-2.5 border-t border-subtle/70 pt-3">
        <SectionLabel>Scales</SectionLabel>
        <div className="flex min-h-[30px] items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink">Text</span>
          <div className="flex items-center gap-1.5">
            <ChartColorPicker
              title="Scale text color & opacity"
              value={appearance.scaleTextColor}
              fallback="#94a3b8"
              onChange={(c) => onPatch({ scaleTextColor: c })}
            />
            <select
              value={appearance.scaleFontSize}
              onChange={(e) =>
                onPatch({ scaleFontSize: Number(e.target.value) })
              }
              className="h-7 rounded-md border border-subtle bg-surface px-1.5 text-[11px] font-medium text-ink focus:border-brand focus:outline-none"
            >
              {[10, 11, 12, 13, 14, 16].map((sz) => (
                <option key={sz} value={sz}>
                  {sz}px
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex min-h-[30px] items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink">Lines</span>
          <ChartColorPicker
            title="Scale border line color & opacity"
            value={appearance.scaleLinesColor}
            fallback="#334155"
            onChange={(c) => onPatch({ scaleLinesColor: c })}
          />
        </div>
      </div>

      <div className="space-y-2.5 border-t border-subtle/70 pt-3">
        <SectionLabel>Buttons</SectionLabel>
        <SelectRow<ChartVisibilityMode>
          label="Navigation"
          value={appearance.navigationButtonsVisibility}
          options={VISIBILITY_OPTIONS}
          onChange={(v) => onPatch({ navigationButtonsVisibility: v })}
        />
        <SelectRow<ChartVisibilityMode>
          label="Pane"
          value={appearance.paneButtonsVisibility}
          options={VISIBILITY_OPTIONS}
          onChange={(v) => onPatch({ paneButtonsVisibility: v })}
        />
      </div>

      <div className="space-y-2.5 border-t border-subtle/70 pt-3">
        <SectionLabel>Margins</SectionLabel>
        <div className="grid grid-cols-3 gap-2">
          <label className="flex flex-col gap-1 text-[11px] text-ink-secondary">
            Top (%)
            <input
              type="number"
              min={0}
              max={40}
              value={appearance.marginTop}
              onChange={(e) =>
                onPatch({
                  marginTop: Math.max(
                    0,
                    Math.min(40, Number(e.target.value) || 0)
                  ),
                })
              }
              className="h-7 rounded-md border border-subtle bg-surface px-2 font-mono text-xs text-ink focus:border-brand focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-ink-secondary">
            Bottom (%)
            <input
              type="number"
              min={0}
              max={40}
              value={appearance.marginBottom}
              onChange={(e) =>
                onPatch({
                  marginBottom: Math.max(
                    0,
                    Math.min(40, Number(e.target.value) || 0)
                  ),
                })
              }
              className="h-7 rounded-md border border-subtle bg-surface px-2 font-mono text-xs text-ink focus:border-brand focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-ink-secondary">
            Right (bars)
            <input
              type="number"
              min={0}
              max={50}
              value={appearance.marginRight}
              onChange={(e) =>
                onPatch({
                  marginRight: Math.max(
                    0,
                    Math.min(50, Number(e.target.value) || 0)
                  ),
                })
              }
              className="h-7 rounded-md border border-subtle bg-surface px-2 font-mono text-xs text-ink focus:border-brand focus:outline-none"
            />
          </label>
        </div>
      </div>
    </div>
  );
}

export function TradeFramingTab({ appearance, onPatch }: TabProps) {
  return (
    <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/35 p-3.5 sm:p-4">
      <TabHeader
        title="General"
        onReset={() =>
          onPatch({
            showQuickTrackButton: DEFAULT_CHART_APPEARANCE.showQuickTrackButton,
            showWatcherLevels: DEFAULT_CHART_APPEARANCE.showWatcherLevels,
            showAiOverlayLevels: DEFAULT_CHART_APPEARANCE.showAiOverlayLevels,
            showRiskRewardBadges: DEFAULT_CHART_APPEARANCE.showRiskRewardBadges,
            overlayControlsVisibility:
              DEFAULT_CHART_APPEARANCE.overlayControlsVisibility,
            tradeSoundEnabled: DEFAULT_CHART_APPEARANCE.tradeSoundEnabled,
            tradeSoundVolume: DEFAULT_CHART_APPEARANCE.tradeSoundVolume,
            tradeSoundPreset: DEFAULT_CHART_APPEARANCE.tradeSoundPreset,
          })
        }
      />

      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
        CandleMind is decision-support only and never places automatic or
        one-click broker orders. These controls manage your visual trade
        framing, Watcher levels, and Vector Engine overlays.
      </div>

      <ToggleRow
        label="Quick Track Setup button"
        hint="Shows + Track Setup button on the chart toolbar"
        checked={appearance.showQuickTrackButton}
        onChange={(v) => onPatch({ showQuickTrackButton: v })}
      />
      <ToggleRow
        label="Setup confirmation sound"
        checked={appearance.tradeSoundEnabled}
        onChange={(v) => onPatch({ tradeSoundEnabled: v })}
        trailing={
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={100}
              value={appearance.tradeSoundVolume}
              disabled={!appearance.tradeSoundEnabled}
              onChange={(e) =>
                onPatch({ tradeSoundVolume: Number(e.target.value) })
              }
              className="w-20 accent-brand disabled:opacity-40"
            />
            <select
              value={appearance.tradeSoundPreset}
              disabled={!appearance.tradeSoundEnabled}
              onChange={(e) =>
                onPatch({
                  tradeSoundPreset: e.target.value as
                    | "chime"
                    | "beep"
                    | "bell",
                })
              }
              className="h-7 rounded-md border border-subtle bg-surface px-2 text-[11px] text-ink focus:border-brand focus:outline-none disabled:opacity-40"
            >
              <option value="chime">Chime</option>
              <option value="beep">Beep</option>
              <option value="bell">Bell</option>
            </select>
          </div>
        }
      />

      <div className="space-y-2.5 border-t border-subtle/70 pt-3">
        <SectionLabel>Appearance</SectionLabel>
        <ToggleRow
          label="Watcher Entry / SL / TP levels"
          checked={appearance.showWatcherLevels}
          onChange={(v) => onPatch({ showWatcherLevels: v })}
        />
        <ToggleRow
          label="Vector Engine AI overlay levels"
          checked={appearance.showAiOverlayLevels}
          onChange={(v) => onPatch({ showAiOverlayLevels: v })}
        />
        <ToggleRow
          label="Risk / Reward ratio badges"
          checked={appearance.showRiskRewardBadges}
          onChange={(v) => onPatch({ showRiskRewardBadges: v })}
        />
        <SelectRow<"always" | "hover">
          label="Overlay controls visibility"
          value={appearance.overlayControlsVisibility}
          options={[
            { value: "hover", label: "Visible on mouse over" },
            { value: "always", label: "Always visible" },
          ]}
          onChange={(v) => onPatch({ overlayControlsVisibility: v })}
        />
      </div>
    </div>
  );
}

export function AlertsTab({ appearance, onPatch }: TabProps) {
  return (
    <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/35 p-3.5 sm:p-4">
      <TabHeader
        title="Chart Line Visibility"
        onReset={() =>
          onPatch({
            showAlertLines: DEFAULT_CHART_APPEARANCE.showAlertLines,
            alertLineColor: DEFAULT_CHART_APPEARANCE.alertLineColor,
            onlyActiveAlerts: DEFAULT_CHART_APPEARANCE.onlyActiveAlerts,
            alertVolumeEnabled: DEFAULT_CHART_APPEARANCE.alertVolumeEnabled,
            alertVolume: DEFAULT_CHART_APPEARANCE.alertVolume,
            autoHideToasts: DEFAULT_CHART_APPEARANCE.autoHideToasts,
          })
        }
      />
      <ToggleRow
        label="Alert lines"
        checked={appearance.showAlertLines}
        onChange={(v) => onPatch({ showAlertLines: v })}
        trailing={
          <ChartColorPicker
            title="Alert line color & opacity"
            value={appearance.alertLineColor}
            fallback="#f59e0b"
            onChange={(c) => onPatch({ alertLineColor: c })}
          />
        }
      />
      <ToggleRow
        label="Only active alerts"
        checked={appearance.onlyActiveAlerts}
        onChange={(v) => onPatch({ onlyActiveAlerts: v })}
      />

      <div className="space-y-2.5 border-t border-subtle/70 pt-3">
        <SectionLabel>Notifications</SectionLabel>
        <ToggleRow
          label="Alert volume"
          checked={appearance.alertVolumeEnabled}
          onChange={(v) => onPatch({ alertVolumeEnabled: v })}
          trailing={
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={100}
                value={appearance.alertVolume}
                disabled={!appearance.alertVolumeEnabled}
                onChange={(e) =>
                  onPatch({ alertVolume: Number(e.target.value) })
                }
                className="w-24 accent-brand disabled:opacity-40"
              />
              <span className="w-8 text-right font-mono text-[10px] text-ink-muted">
                {appearance.alertVolume}%
              </span>
            </div>
          }
        />
        <ToggleRow
          label="Automatically hide toasts"
          hint="Dismiss chart confirmation and alert popups automatically after a few seconds"
          checked={appearance.autoHideToasts}
          onChange={(v) => onPatch({ autoHideToasts: v })}
        />
      </div>
    </div>
  );
}

export function EventsTab({ appearance, onPatch }: TabProps) {
  return (
    <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/35 p-3.5 sm:p-4">
      <TabHeader
        title="Events"
        onReset={() =>
          onPatch({
            showPredictionsOnChart:
              DEFAULT_CHART_APPEARANCE.showPredictionsOnChart,
            predictionsFilter: DEFAULT_CHART_APPEARANCE.predictionsFilter,
            showSessionBreaks: DEFAULT_CHART_APPEARANCE.showSessionBreaks,
            sessionBreakColor: DEFAULT_CHART_APPEARANCE.sessionBreakColor,
            sessionBreakStyle: DEFAULT_CHART_APPEARANCE.sessionBreakStyle,
            showEconomicEvents: DEFAULT_CHART_APPEARANCE.showEconomicEvents,
            onlyFutureEvents: DEFAULT_CHART_APPEARANCE.onlyFutureEvents,
            showEventBreaks: DEFAULT_CHART_APPEARANCE.showEventBreaks,
            eventBreakColor: DEFAULT_CHART_APPEARANCE.eventBreakColor,
            showLatestNews: DEFAULT_CHART_APPEARANCE.showLatestNews,
            newsNotification: DEFAULT_CHART_APPEARANCE.newsNotification,
          })
        }
      />
      <ToggleRow
        label="Saved predictions & ideas"
        checked={appearance.showPredictionsOnChart}
        onChange={(v) => onPatch({ showPredictionsOnChart: v })}
        trailing={
          <select
            value={appearance.predictionsFilter}
            disabled={!appearance.showPredictionsOnChart}
            onChange={(e) =>
              onPatch({
                predictionsFilter: e.target.value as "all" | "directional",
              })
            }
            className="h-7 rounded-md border border-subtle bg-surface px-2 text-[11px] text-ink focus:border-brand focus:outline-none disabled:opacity-40"
          >
            <option value="all">All ideas</option>
            <option value="directional">Directional only</option>
          </select>
        }
      />

      <ToggleRow
        label="Session breaks"
        hint="UTC day boundary lines on intraday timeframes"
        checked={appearance.showSessionBreaks}
        onChange={(v) => onPatch({ showSessionBreaks: v })}
        trailing={
          <ChartColorPicker
            title="Session break color, opacity & style"
            value={appearance.sessionBreakColor}
            fallback="#3b82f6"
            onChange={(c) => onPatch({ sessionBreakColor: c })}
            lineStyle={appearance.sessionBreakStyle}
            onChangeLineStyle={(s) => onPatch({ sessionBreakStyle: s })}
          />
        }
      />

      <ToggleRow
        label="Economic events"
        checked={appearance.showEconomicEvents}
        onChange={(v) => onPatch({ showEconomicEvents: v })}
      />
      <ToggleRow
        label="Only future events"
        indent
        checked={appearance.onlyFutureEvents}
        onChange={(v) => onPatch({ onlyFutureEvents: v })}
      />
      <ToggleRow
        label="Events breaks"
        indent
        checked={appearance.showEventBreaks}
        onChange={(v) => onPatch({ showEventBreaks: v })}
        trailing={
          <ChartColorPicker
            title="Event break color & opacity"
            value={appearance.eventBreakColor}
            fallback="#64748b"
            onChange={(c) => onPatch({ eventBreakColor: c })}
          />
        }
      />

      <ToggleRow
        label="Latest news"
        checked={appearance.showLatestNews}
        onChange={(v) => onPatch({ showLatestNews: v })}
      />
      <ToggleRow
        label="News notification"
        checked={appearance.newsNotification}
        onChange={(v) => onPatch({ newsNotification: v })}
      />
    </div>
  );
}
