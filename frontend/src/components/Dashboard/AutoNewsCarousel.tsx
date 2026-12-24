import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import type { NewsArticleDto } from "../../lib/api";

const DEFAULT_NEWS_IMAGE = "/default-news.jpg";

function formatTimeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return "Just now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function sentimentBadgeClass(label: NewsArticleDto["sentiment_label"]): string {
  if (label === "bullish") {
    return "border-emerald-500/40 bg-emerald-500/15 text-emerald-400";
  }
  if (label === "bearish") {
    return "border-rose-500/40 bg-rose-500/15 text-rose-400";
  }
  return "border-slate-500/35 bg-slate-500/15 text-slate-300";
}

interface AutoNewsCarouselProps {
  articles: NewsArticleDto[];
  autoRotate?: boolean;
  rotateSeconds?: number;
}

export function AutoNewsCarousel({
  articles,
  autoRotate = true,
  rotateSeconds = 6,
}: AutoNewsCarouselProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const count = articles.length;
  const safeIndex = count > 0 ? index % count : 0;

  useEffect(() => {
    if (!autoRotate || paused || count <= 1) return;
    const ms = Math.max(3000, rotateSeconds * 1000);
    const id = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % count);
    }, ms);
    return () => window.clearInterval(id);
  }, [autoRotate, paused, count, rotateSeconds]);

  if (count === 0) {
    return null;
  }

  const active = articles[safeIndex];
  const imgSrc = active.image_url?.trim() || DEFAULT_NEWS_IMAGE;

  return (
    <section
      className="relative overflow-hidden rounded-2xl border border-subtle bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="grid grid-cols-1 md:grid-cols-12">
        {/* Left: News Image */}
        <div className="relative h-48 overflow-hidden bg-surface-muted sm:h-56 md:col-span-5 md:h-auto md:min-h-[215px]">
          <img
            key={active.id}
            src={imgSrc}
            alt={active.title}
            onError={(e) => {
              const target = e.currentTarget;
              if (!target.src.endsWith(DEFAULT_NEWS_IMAGE)) {
                target.src = DEFAULT_NEWS_IMAGE;
              }
            }}
            className="h-full w-full object-cover transition-transform duration-700"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent md:bg-gradient-to-r md:from-transparent md:to-black/25" />
          <div className="absolute left-3 top-3 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-400 backdrop-blur-sm">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
              Latest News
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase backdrop-blur-sm ${sentimentBadgeClass(active.sentiment_label)}`}
            >
              {active.sentiment_label}
            </span>
          </div>
        </div>

        {/* Right: Headline, Summary & Controls */}
        <div className="flex flex-col justify-between p-4 sm:p-5 md:col-span-7">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
              <span className="font-semibold uppercase tracking-wide text-brand-text">
                {active.publisher} · {formatTimeAgo(active.published_at)}
              </span>
              <span className="font-mono text-[10px]">
                {safeIndex + 1} / {count}
                {autoRotate && !paused ? " · Auto" : paused ? " · Paused" : ""}
              </span>
            </div>

            <a
              href={active.url}
              target="_blank"
              rel="noreferrer"
              className="mt-2 block text-base font-bold leading-snug text-ink transition hover:text-brand-text sm:text-lg"
            >
              {active.title}
            </a>

            {active.summary && (
              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-ink-secondary">
                {active.summary}
              </p>
            )}
          </div>

          {/* Bottom Controls: Dots + Prev/Next + Links */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-subtle/80 pt-3">
            <div className="flex items-center gap-1.5">
              {articles.slice(0, 8).map((art, i) => (
                <button
                  key={art.id}
                  type="button"
                  aria-label={`Show news slide ${i + 1}`}
                  onClick={() => setIndex(i)}
                  className={`h-1.5 rounded-full transition-all ${
                    i === safeIndex
                      ? "w-6 bg-brand"
                      : "w-1.5 bg-surface-muted hover:bg-ink-muted"
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous news"
                onClick={() => setIndex((prev) => (prev - 1 + count) % count)}
                className="rounded-lg border border-subtle bg-surface-muted/50 px-2.5 py-1 text-xs font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink"
              >
                ←
              </button>
              <button
                type="button"
                aria-label="Next news"
                onClick={() => setIndex((prev) => (prev + 1) % count)}
                className="rounded-lg border border-subtle bg-surface-muted/50 px-2.5 py-1 text-xs font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink"
              >
                →
              </button>
              <a
                href={active.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg bg-brand px-3 py-1 text-xs font-bold text-brand-fg transition hover:bg-brand-hover"
              >
                Read Story →
              </a>
              <Link
                to="/news"
                className="hidden rounded-lg border border-subtle bg-surface-muted/50 px-2.5 py-1 text-xs font-semibold text-ink-secondary transition hover:text-ink sm:inline-block"
              >
                All News
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
