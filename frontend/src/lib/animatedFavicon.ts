function buildCandleFrameUri(params: {
  outerTransform: string;
  innerTransform: string;
  haloOpacity: number;
  haloRadius: number;
}): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none">
<defs>
<radialGradient id="h" cx="50%" cy="50%" r="50%">
<stop offset="0%" stop-color="#FCD34D" stop-opacity="${params.haloOpacity}"/>
<stop offset="60%" stop-color="#F59E0B" stop-opacity="${(params.haloOpacity * 0.35).toFixed(2)}"/>
<stop offset="100%" stop-color="#F59E0B" stop-opacity="0"/>
</radialGradient>
<linearGradient id="o" x1="0.5" y1="0" x2="0.5" y2="1">
<stop offset="0%" stop-color="#FDE68A"/>
<stop offset="45%" stop-color="#F59E0B"/>
<stop offset="100%" stop-color="#EA580C"/>
</linearGradient>
<linearGradient id="i" x1="0.5" y1="0" x2="0.5" y2="1">
<stop offset="0%" stop-color="#FFFFFF"/>
<stop offset="55%" stop-color="#FEF3C7"/>
<stop offset="100%" stop-color="#FBBF24"/>
</linearGradient>
<linearGradient id="w" x1="0" y1="0" x2="1" y2="0">
<stop offset="0%" stop-color="#B45309"/>
<stop offset="32%" stop-color="#FBBF24"/>
<stop offset="68%" stop-color="#F59E0B"/>
<stop offset="100%" stop-color="#92400E"/>
</linearGradient>
</defs>
<circle cx="16" cy="9" r="${params.haloRadius}" fill="url(#h)"/>
<g transform="${params.outerTransform}">
<path d="M16 1.6C16.9 4.4 20.8 6.8 20.8 10.6C20.8 13.4 18.7 15.2 16 15.2C13.3 15.2 11.2 13.4 11.2 10.6C11.2 6.8 15.1 4.4 16 1.6Z" fill="url(#o)"/>
</g>
<g transform="${params.innerTransform}">
<path d="M16 6.2C16.6 7.9 18.3 9.1 18.3 11.2C18.3 12.7 17.3 13.9 16 13.9C14.7 13.9 13.7 12.7 13.7 11.2C13.7 9.1 15.4 7.9 16 6.2Z" fill="url(#i)"/>
</g>
<path d="M16 13.4C15.8 14.8 16.2 15.7 16 17.2" stroke="#451A03" stroke-width="1.4" stroke-linecap="round"/>
<circle cx="16" cy="13.8" r="0.9" fill="#FDE68A"/>
<rect x="10.2" y="16.6" width="11.6" height="13.6" rx="2.2" fill="url(#w)"/>
<ellipse cx="16" cy="17" rx="5.8" ry="1.4" fill="#FDE68A" fill-opacity="0.9"/>
<path d="M12.2 17.6V21.6C12.2 22.3 12.7 22.8 13.2 22.8C13.7 22.8 14.2 22.3 14.2 21.6V17.9Z" fill="#FEF3C7" fill-opacity="0.45"/>
<rect x="9" y="29.6" width="14" height="1.4" rx="0.7" fill="#F59E0B" fill-opacity="0.28"/>
</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const FAVICON_FRAMES = [
  buildCandleFrameUri({
    outerTransform: "rotate(0 16 14)",
    innerTransform: "rotate(0 16 13.5)",
    haloOpacity: 0.58,
    haloRadius: 8.2,
  }),
  buildCandleFrameUri({
    outerTransform: "translate(0 -0.4) rotate(-5 16 14)",
    innerTransform: "translate(0 -0.3) rotate(-3 16 13.5)",
    haloOpacity: 0.78,
    haloRadius: 9.2,
  }),
  buildCandleFrameUri({
    outerTransform: "translate(0 0.2) rotate(4.5 16 14)",
    innerTransform: "translate(0 0.1) rotate(3.5 16 13.5)",
    haloOpacity: 0.52,
    haloRadius: 7.8,
  }),
  buildCandleFrameUri({
    outerTransform: "translate(0 -0.6) rotate(-2.5 16 14)",
    innerTransform: "translate(0 -0.4) rotate(-1.5 16 13.5)",
    haloOpacity: 0.85,
    haloRadius: 9.6,
  }),
];

/**
 * Animates the browser tab favicon with a lightweight flickering candle flame
 * while the tab is visible and reduced motion is not requested.
 */
export function startAnimatedFavicon(): () => void {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return () => {};
  }
  const prefersReduced =
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (prefersReduced) {
    return () => {};
  }

  let link = document.getElementById("cm-favicon") as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.id = "cm-favicon";
    link.rel = "icon";
    link.type = "image/svg+xml";
    document.head.appendChild(link);
  }

  let frameIdx = 0;
  let timer: number | null = null;

  const stop = () => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  };

  const tick = () => {
    if (!link) return;
    link.href = FAVICON_FRAMES[frameIdx];
    frameIdx = (frameIdx + 1) % FAVICON_FRAMES.length;
  };

  const start = () => {
    if (timer !== null || document.visibilityState !== "visible") return;
    tick();
    timer = window.setInterval(tick, 480);
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") start();
    else stop();
  };

  document.addEventListener("visibilitychange", onVisibilityChange);
  start();

  return () => {
    stop();
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
