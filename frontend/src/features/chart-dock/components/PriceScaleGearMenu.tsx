import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  CHART_TIMEZONE_OPTIONS,
  type ChartAppearance,
  type PriceScaleModeKey,
} from "../../../components/Chart/chartConstants";
import {
  getTimezoneOffsetLabel,
  resolveTimezone,
} from "../../../pages/chart/TradingChart/chartTransforms";

interface PriceScaleGearMenuProps {
  appearance: ChartAppearance;
  scaleMode: PriceScaleModeKey;
  autoScale: boolean;
  onChangeAppearance: (next: ChartAppearance) => void;
  onChangeScaleMode: (next: PriceScaleModeKey) => void;
  onToggleAutoScale: () => void;
  onResetScale: () => void;
  onOpenMoreSettings: () => void;
}

export function PriceScaleGearMenu({
  appearance,
  scaleMode,
  autoScale,
  onChangeAppearance,
  onChangeScaleMode,
  onToggleAutoScale,
  onResetScale,
  onOpenMoreSettings,
}: PriceScaleGearMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [tzOpen, setTzOpen] = useState(false);
  const [clockText, setClockText] = useState("");
  const [menuPos, setMenuPos] = useState({ bottom: 40, right: 16 });
  const gearRef = useRef<HTMLButtonElement | null>(null);
  const tzRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const updateClock = () => {
      try {
        const tz = resolveTimezone(appearance.timezone);
        const time = new Intl.DateTimeFormat("en-GB", {
          timeZone: tz,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }).format(new Date());
        setClockText(`${time} ${getTimezoneOffsetLabel(appearance.timezone)}`);
      } catch {
        setClockText("");
      }
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(id);
  }, [appearance.timezone]);

  useLayoutEffect(() => {
    const anchor = menuOpen ? gearRef.current : tzOpen ? tzRef.current : null;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    setMenuPos({
      bottom: window.innerHeight - rect.top + 6,
      right: Math.max(12, window.innerWidth - rect.right),
    });
  }, [menuOpen, tzOpen]);

  useEffect(() => {
    if (!menuOpen && !tzOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        gearRef.current?.contains(target) ||
        tzRef.current?.contains(target)
      ) {
        return;
      }
      setMenuOpen(false);
      setTzOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setTzOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen, tzOpen]);

  const patch = (p: Partial<ChartAppearance>) =>
    onChangeAppearance({ ...appearance, ...p });

  const itemCls =
    "flex w-full items-center justify-between gap-4 rounded-md px-2.5 py-1.5 text-left text-[11px] text-ink transition hover:bg-surface-muted";

  return (
    <div className="flex items-center justify-end gap-2 border-t border-subtle/60 bg-surface px-2.5 py-1 text-[10px]">
      <button
        ref={tzRef}
        type="button"
        onClick={() => {
          setTzOpen((o) => !o);
          setMenuOpen(false);
        }}
        title="Click to change chart timezone"
        className="font-mono text-[10px] text-ink-muted transition hover:text-brand-text"
      >
        {clockText}
      </button>

      <button
        ref={gearRef}
        type="button"
        onClick={() => {
          setMenuOpen((o) => !o);
          setTzOpen(false);
        }}
        title="Price scale settings"
        aria-label="Price scale settings"
        className="flex h-5 w-5 items-center justify-center rounded text-ink-muted transition hover:bg-surface-muted hover:text-ink"
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
        >
          <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
          <circle cx="12" cy="12" r="2.8" />
        </svg>
      </button>

      {menuOpen &&
        createPortal(
          <div
            ref={menuRef}
            style={{ bottom: menuPos.bottom, right: menuPos.right }}
            className="fixed z-[90] w-60 rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => {
                onResetScale();
                setMenuOpen(false);
              }}
              className={itemCls}
            >
              <span>↺ Reset price scale</span>
              <span className="font-mono text-[9px] text-ink-muted">Alt+R</span>
            </button>

            <div className="my-1 border-t border-subtle/70" />

            <button
              type="button"
              onClick={onToggleAutoScale}
              className={itemCls}
            >
              <span>Auto (fits data to screen)</span>
              <span className="text-brand-text">{autoScale ? "✓" : ""}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                patch({ lockPriceToBarRatio: !appearance.lockPriceToBarRatio })
              }
              className={itemCls}
            >
              <span>Lock price to bar ratio</span>
              <span className="text-brand-text">
                {appearance.lockPriceToBarRatio ? "✓" : ""}
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                patch({ scalePriceChartOnly: !appearance.scalePriceChartOnly })
              }
              className={itemCls}
            >
              <span>Scale price chart only</span>
              <span className="text-brand-text">
                {appearance.scalePriceChartOnly ? "✓" : ""}
              </span>
            </button>
            <button
              type="button"
              onClick={() => patch({ invertScale: !appearance.invertScale })}
              className={itemCls}
            >
              <span>Invert scale</span>
              <span className="flex items-center gap-2">
                <span className="text-brand-text">
                  {appearance.invertScale ? "✓" : ""}
                </span>
                <span className="font-mono text-[9px] text-ink-muted">
                  Alt+I
                </span>
              </span>
            </button>

            <div className="my-1 border-t border-subtle/70" />

            {(
              [
                { id: "normal", label: "Regular", hint: "" },
                { id: "percent", label: "Percent", hint: "Alt+P" },
                { id: "indexed100", label: "Indexed to 100", hint: "" },
                { id: "log", label: "Logarithmic", hint: "Alt+L" },
              ] as Array<{ id: PriceScaleModeKey; label: string; hint: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeScaleMode(opt.id)}
                className={itemCls}
              >
                <span>{opt.label}</span>
                <span className="flex items-center gap-2">
                  <span className="text-brand-text">
                    {scaleMode === opt.id ? "✓" : ""}
                  </span>
                  {opt.hint && (
                    <span className="font-mono text-[9px] text-ink-muted">
                      {opt.hint}
                    </span>
                  )}
                </span>
              </button>
            ))}

            <div className="my-1 border-t border-subtle/70" />

            <button
              type="button"
              onClick={() =>
                patch({
                  priceScalePosition:
                    appearance.priceScalePosition === "right" ? "left" : "right",
                })
              }
              className={itemCls}
            >
              <span>
                Move scale to{" "}
                {appearance.priceScalePosition === "right" ? "left" : "right"}
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                patch({ showPlusButton: !appearance.showPlusButton })
              }
              className={itemCls}
            >
              <span>Plus button</span>
              <span className="text-brand-text">
                {appearance.showPlusButton ? "✓" : ""}
              </span>
            </button>

            <div className="my-1 border-t border-subtle/70" />

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenMoreSettings();
              }}
              className={itemCls}
            >
              <span>⚙ More settings...</span>
            </button>
          </div>,
          document.body
        )}

      {tzOpen &&
        createPortal(
          <div
            ref={menuRef}
            style={{ bottom: menuPos.bottom, right: menuPos.right }}
            className="fixed z-[90] max-h-64 w-56 overflow-y-auto rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl"
          >
            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-muted">
              Chart Timezone
            </div>
            {CHART_TIMEZONE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  patch({ timezone: opt.value });
                  setTzOpen(false);
                }}
                className={itemCls}
              >
                <span className="truncate">{opt.label}</span>
                <span className="text-brand-text">
                  {appearance.timezone === opt.value ? "✓" : ""}
                </span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
}
