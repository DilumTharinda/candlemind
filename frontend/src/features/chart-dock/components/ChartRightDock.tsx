import { useState } from "react";

import type { ChartDrawing } from "../../../pages/chart/drawing/DrawingOverlay";
import type {
  AlertDto,
  MarketCategory,
  MarketSymbolInfo,
} from "../../../lib/api";
import type { SymbolDetailsData } from "../hooks/useSymbolDetailsData";
import type { RightDockTab } from "../types";
import { AlertsPanel } from "./AlertsPanel";
import { SymbolDetailsPanel } from "./SymbolDetailsPanel";
import { WatchlistPanel } from "./WatchlistPanel";

const DOCK_WIDTH_KEY = "candlemind_right_dock_width";
const WATCHLIST_HEIGHT_KEY = "candlemind_watchlist_height";

interface ChartRightDockProps {
  activeTab: RightDockTab;
  activeSymbol: string;
  symbolName?: string;
  activeMarket: MarketCategory;
  currentPrice?: number | null;
  changePct24h?: number | null;
  volume24h?: number | null;
  timezone?: string;
  pinnedSymbols: string[];
  symbolCatalog: MarketSymbolInfo[];
  detailsData: SymbolDetailsData;
  alerts: AlertDto[];
  drawings: ChartDrawing[];
  selectedDrawingId: string | null;
  onClose: () => void;
  onSelectSymbol: (sym: string, market: MarketCategory, exchange?: string) => void;
  onAddSymbolClick: () => void;
  onRemoveSymbol: (sym: string, market: MarketCategory, exchange?: string) => void;
  onCreateAlert: (payload: {
    symbol: string;
    market: MarketCategory;
    condition: "price_above" | "price_below";
    target_price: number;
  }) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
  onCheckAlerts: () => Promise<void>;
  onSelectDrawing: (id: string | null) => void;
  onDeleteDrawing: (id: string) => void;
}

export function ChartRightDock({
  activeTab,
  activeSymbol,
  symbolName,
  activeMarket,
  currentPrice,
  changePct24h,
  volume24h,
  timezone,
  pinnedSymbols,
  symbolCatalog,
  detailsData,
  alerts,
  drawings,
  selectedDrawingId,
  onClose,
  onSelectSymbol,
  onAddSymbolClick,
  onRemoveSymbol,
  onCreateAlert,
  onDeleteAlert,
  onCheckAlerts,
  onSelectDrawing,
  onDeleteDrawing,
}: ChartRightDockProps) {
  const [width, setWidth] = useState<number>(() => {
    try {
      const n = Number(window.localStorage.getItem(DOCK_WIDTH_KEY));
      return Number.isFinite(n) && n >= 260 && n <= 440 ? n : 310;
    } catch {
      return 310;
    }
  });
  const [watchlistH, setWatchlistH] = useState<number>(() => {
    try {
      const n = Number(window.localStorage.getItem(WATCHLIST_HEIGHT_KEY));
      return Number.isFinite(n) && n >= 150 && n <= 460 ? n : 220;
    } catch {
      return 220;
    }
  });

  if (!activeTab) return null;

  const startHorizontalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(260, Math.min(440, startW + (startX - ev.clientX)));
      setWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      try {
        window.localStorage.setItem(DOCK_WIDTH_KEY, String(width));
      } catch {
        // ignore
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startVerticalSplit = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = watchlistH;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(150, Math.min(460, startH + (ev.clientY - startY)));
      setWatchlistH(next);
      try {
        window.localStorage.setItem(WATCHLIST_HEIGHT_KEY, String(next));
      } catch {
        // ignore
      }
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const content = (
    <div className="flex h-full w-full flex-col overflow-hidden bg-surface">
      {/* Mobile / tablet close header */}
      <div className="flex items-center justify-between border-b border-subtle px-3 py-2 lg:hidden">
        <span className="text-xs font-bold uppercase tracking-wider text-ink">
          {activeTab === "watchlist"
            ? "Watchlist & Details"
            : activeTab === "alerts"
              ? "Alerts & Log"
              : "Object Tree"}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded px-2 py-0.5 text-xs font-semibold text-ink-muted hover:text-ink"
        >
          ✕
        </button>
      </div>

      {activeTab === "watchlist" && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <WatchlistPanel
            activeSymbol={activeSymbol}
            pinnedSymbols={pinnedSymbols}
            symbolCatalog={symbolCatalog}
            livePrices={
              currentPrice !== null && currentPrice !== undefined
                ? {
                    [activeSymbol.toUpperCase()]: {
                      price: currentPrice,
                      changePct: changePct24h ?? undefined,
                    },
                  }
                : undefined
            }
            height={watchlistH}
            onSelectSymbol={onSelectSymbol}
            onAddSymbolClick={onAddSymbolClick}
            onRemoveSymbol={onRemoveSymbol}
          />
          <div
            role="separator"
            onMouseDown={startVerticalSplit}
            title="Drag to resize Watchlist / Details"
            className="flex h-1.5 shrink-0 cursor-row-resize items-center justify-center border-y border-subtle bg-surface-muted/40 transition hover:bg-brand/30"
          />
          <SymbolDetailsPanel
            symbol={activeSymbol}
            symbolName={symbolName}
            market={activeMarket}
            currentPrice={currentPrice}
            changePct24h={changePct24h}
            volume24h={volume24h}
            timezone={timezone}
            data={detailsData}
          />
        </div>
      )}

      {activeTab === "alerts" && (
        <AlertsPanel
          activeSymbol={activeSymbol}
          activeMarket={activeMarket}
          currentPrice={currentPrice}
          alerts={alerts}
          onCreateAlert={onCreateAlert}
          onDeleteAlert={onDeleteAlert}
          onCheckAlerts={onCheckAlerts}
        />
      )}

      {activeTab === "objects" && (
        <div className="flex h-full flex-col bg-surface text-xs">
          <div className="flex shrink-0 items-center justify-between border-b border-subtle px-3 py-2.5">
            <span className="font-bold text-ink">
              Object Tree ({drawings.length})
            </span>
            <button
              type="button"
              onClick={onClose}
              className="hidden text-xs text-ink-muted hover:text-ink lg:inline"
            >
              ✕
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {drawings.length === 0 ? (
              <div className="p-4 text-center text-[11px] text-ink-muted">
                No drawings on this chart yet.
              </div>
            ) : (
              <div className="space-y-1">
                {drawings.map((d) => (
                  <div
                    key={d.id}
                    onClick={() => onSelectDrawing(d.id)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 transition ${
                      selectedDrawingId === d.id
                        ? "border-brand bg-brand/15 text-ink"
                        : "border-subtle/50 hover:bg-surface-muted text-ink-secondary"
                    }`}
                  >
                    <span className="truncate font-medium capitalize">
                      {d.text || d.tool.replace(/_/g, " ")}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteDrawing(d.id);
                      }}
                      className="text-[11px] text-ink-muted hover:text-rose-400"
                    >
                      🗑
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop docked resizable panel (sticky full-height matching VectorPanel & TrendFollower) */}
      <div
        style={{ width }}
        className="relative hidden shrink-0 overflow-hidden rounded-xl border border-subtle bg-surface lg:sticky lg:top-16 lg:flex lg:h-[calc(100vh-4.5rem)]"
      >
        <div
          role="separator"
          onMouseDown={startHorizontalResize}
          title="Drag to resize panel"
          className="absolute bottom-0 left-0 top-0 z-10 w-1 cursor-col-resize hover:bg-brand/40"
        />
        {content}
      </div>

      {/* Mobile / tablet slide-over drawer */}
      <div
        className="fixed inset-0 z-50 flex justify-end bg-black/50 lg:hidden"
        onClick={onClose}
      >
        <div
          className="h-full w-[88vw] max-w-[340px] border-l border-subtle bg-surface shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {content}
        </div>
      </div>
    </>
  );
}
