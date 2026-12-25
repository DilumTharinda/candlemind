import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import {
  SEASONAL_CONFIG_EVENT,
  SEASONAL_PREVIEW_EVENT,
  readSeasonalEffectsConfig,
  resolveActiveSeasonalEffect,
  type SeasonalEffectId,
  type SeasonalEffectsConfig,
} from "../lib/seasonalEffects";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  angle: number;
  spin: number;
  phase: number;
  color: string;
  life: number;
  maxLife: number;
}

export function SeasonalEffectsLayer() {
  const location = useLocation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [config, setConfig] = useState<SeasonalEffectsConfig>(() =>
    readSeasonalEffectsConfig()
  );
  const [previewEffect, setPreviewEffect] = useState<SeasonalEffectId | null>(
    null
  );
  const previewTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onConfigUpdate = (ev: Event) => {
      const custom = ev as CustomEvent<SeasonalEffectsConfig>;
      setConfig(custom.detail ?? readSeasonalEffectsConfig());
    };
    const onPreview = (ev: Event) => {
      const custom = ev as CustomEvent<{
        effectId: SeasonalEffectId;
        durationMs?: number;
      }>;
      if (!custom.detail?.effectId) return;
      setPreviewEffect(custom.detail.effectId);
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
      previewTimerRef.current = window.setTimeout(() => {
        setPreviewEffect(null);
        previewTimerRef.current = null;
      }, custom.detail.durationMs ?? 8000);
    };
    const onStorage = () => setConfig(readSeasonalEffectsConfig());

    window.addEventListener(SEASONAL_CONFIG_EVENT, onConfigUpdate);
    window.addEventListener(SEASONAL_PREVIEW_EVENT, onPreview);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SEASONAL_CONFIG_EVENT, onConfigUpdate);
      window.removeEventListener(SEASONAL_PREVIEW_EVENT, onPreview);
      window.removeEventListener("storage", onStorage);
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
    };
  }, []);

  const isChartRoute = location.pathname.startsWith("/chart");
  const scheduledEffect = resolveActiveSeasonalEffect(config);
  const activeEffect: SeasonalEffectId | null =
    previewEffect ?? (config.pauseOnChart && isChartRoute ? null : scheduledEffect);

  useEffect(() => {
    if (!activeEffect) return;

    // Respect OS reduced-motion accessibility preference
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches &&
      !previewEffect
    ) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const isMobile = window.innerWidth < 768;
    const festive = config.intensity === "festive";
    const baseCount = isMobile ? (festive ? 30 : 18) : festive ? 58 : 34;

    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const particles: Particle[] = [];
    const spawnBurst = (cx: number, cy: number) => {
      const palette = ["#f5a623", "#fbbf24", "#34d399", "#38bdf8", "#fde68a"];
      const burstColor = palette[Math.floor(Math.random() * palette.length)];
      const count = isMobile ? 14 : 22;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const speed = 1.1 + Math.random() * (festive ? 2.8 : 2.1);
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 1.4 + Math.random() * 1.8,
          alpha: festive ? 0.72 : 0.48,
          angle: 0,
          spin: 0,
          phase: 0,
          color: burstColor,
          life: 0,
          maxLife: 45 + Math.random() * 35,
        });
      }
    };

    const makeAmbientParticle = (randomY: boolean): Particle => {
      if (activeEffect === "christmas_snow") {
        return {
          x: Math.random() * width,
          y: randomY ? Math.random() * height : -12,
          vx: (Math.random() - 0.5) * 0.4,
          vy: 0.45 + Math.random() * (festive ? 1.15 : 0.8),
          size: 1.5 + Math.random() * (festive ? 3.2 : 2.4),
          alpha: (festive ? 0.45 : 0.28) + Math.random() * 0.35,
          angle: 0,
          spin: 0,
          phase: Math.random() * Math.PI * 2,
          color: "#e2e8f0",
          life: 0,
          maxLife: 999,
        };
      }
      if (activeEffect === "spring_blossom") {
        const colors = ["#fda4af", "#fbcfe8", "#fef2f2", "#f9a8d4"];
        return {
          x: Math.random() * width,
          y: randomY ? Math.random() * height : -16,
          vx: 0.3 + Math.random() * 0.6,
          vy: 0.45 + Math.random() * 0.85,
          size: 3.2 + Math.random() * 3.4,
          alpha: (festive ? 0.45 : 0.28) + Math.random() * 0.25,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 0.04,
          phase: Math.random() * Math.PI * 2,
          color: colors[Math.floor(Math.random() * colors.length)],
          life: 0,
          maxLife: 999,
        };
      }
      if (activeEffect === "vesak_lanterns") {
        const colors = ["#fbbf24", "#f59e0b", "#fde68a", "#fb923c"];
        return {
          x: Math.random() * width,
          y: randomY ? Math.random() * height : height + 18,
          vx: (Math.random() - 0.5) * 0.25,
          vy: -(0.3 + Math.random() * (festive ? 0.7 : 0.45)),
          size: 3.5 + Math.random() * (festive ? 5.5 : 4.0),
          alpha: (festive ? 0.36 : 0.22) + Math.random() * 0.22,
          angle: 0,
          spin: 0,
          phase: Math.random() * Math.PI * 2,
          color: colors[Math.floor(Math.random() * colors.length)],
          life: 0,
          maxLife: 999,
        };
      }
      // autumn_leaves
      const colors = ["#f59e0b", "#ea580c", "#d97706", "#b45309"];
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -16,
        vx: 0.25 + Math.random() * 0.55,
        vy: 0.55 + Math.random() * 0.9,
        size: 4.0 + Math.random() * 3.5,
        alpha: (festive ? 0.42 : 0.26) + Math.random() * 0.22,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.045,
        phase: Math.random() * Math.PI * 2,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 0,
        maxLife: 999,
      };
    };

    if (activeEffect === "new_year_fireworks") {
      spawnBurst(width * (0.2 + Math.random() * 0.6), height * (0.12 + Math.random() * 0.22));
    } else {
      for (let i = 0; i < baseCount; i++) {
        particles.push(makeAmbientParticle(true));
      }
    }

    let rafId = 0;
    let tick = 0;
    let paused = document.visibilityState !== "visible";

    const onVisibility = () => {
      paused = document.visibilityState !== "visible";
      if (!paused && rafId === 0) {
        rafId = window.requestAnimationFrame(draw);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const draw = () => {
      if (paused) {
        rafId = 0;
        return;
      }
      tick += 1;
      ctx.clearRect(0, 0, width, height);

      if (activeEffect === "new_year_fireworks") {
        const interval = festive ? 55 : 95;
        if (tick % interval === 0 && particles.length < 120) {
          spawnBurst(
            width * (0.12 + Math.random() * 0.76),
            height * (0.1 + Math.random() * 0.26)
          );
        }
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.life += 1;
          p.x += p.vx;
          p.y += p.vy;
          p.vx *= 0.975;
          p.vy = p.vy * 0.975 + 0.025;
          const progress = p.life / p.maxLife;
          if (progress >= 1) {
            particles.splice(i, 1);
            continue;
          }
          ctx.save();
          ctx.globalAlpha = p.alpha * (1 - progress);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      } else {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.phase += 0.018;
          p.x += p.vx + Math.sin(p.phase) * 0.35;
          p.y += p.vy;
          p.angle += p.spin;

          if (activeEffect === "vesak_lanterns") {
            if (p.y < -20) {
              particles[i] = makeAmbientParticle(false);
              continue;
            }
          } else if (p.y > height + 20 || p.x > width + 24 || p.x < -24) {
            particles[i] = makeAmbientParticle(false);
            continue;
          }

          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          if (activeEffect === "christmas_snow") {
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(0, 0, p.size, 0, Math.PI * 2);
            ctx.fill();
          } else if (activeEffect === "vesak_lanterns") {
            const grad = ctx.createRadialGradient(0, 0, 0.5, 0, 0, p.size * 2.2);
            grad.addColorStop(0, p.color);
            grad.addColorStop(1, "rgba(251, 191, 36, 0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 2.2, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Petal or Autumn Leaf ellipse
            ctx.rotate(p.angle);
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.ellipse(0, 0, p.size, p.size * 0.52, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [activeEffect, config.intensity, previewEffect]);

  if (!activeEffect) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40"
    />
  );
}
