export type SeasonalEffectId =
  | "christmas_snow"
  | "new_year_fireworks"
  | "spring_blossom"
  | "vesak_lanterns"
  | "autumn_leaves";

export type SeasonalIntensity = "subtle" | "festive";

export interface SeasonalEffectMeta {
  id: SeasonalEffectId;
  name: string;
  dateLabel: string;
  description: string;
}

export interface SeasonalEffectsConfig {
  enabled: boolean;
  intensity: SeasonalIntensity;
  pauseOnChart: boolean;
  effects: Record<SeasonalEffectId, boolean>;
}

export const SEASONAL_EFFECT_CATALOG: SeasonalEffectMeta[] = [
  {
    id: "christmas_snow",
    name: "Christmas Snowfall",
    dateLabel: "Dec 20 – Dec 28",
    description: "Gentle drifting snowflakes with soft horizontal sway.",
  },
  {
    id: "new_year_fireworks",
    name: "New Year Fireworks & Sparkles",
    dateLabel: "Dec 31 – Jan 3",
    description: "Subtle celebratory gold and emerald spark bursts along the top edge.",
  },
  {
    id: "spring_blossom",
    name: "Spring Cherry Blossoms",
    dateLabel: "Feb 13 – Feb 16",
    description: "Delicate slow-drifting rose and ivory blossom petals.",
  },
  {
    id: "vesak_lanterns",
    name: "Festive Lantern Glow",
    dateLabel: "May 1 – May 31",
    description: "Warm golden bokeh lanterns gently floating upward.",
  },
  {
    id: "autumn_leaves",
    name: "Autumn Leaves",
    dateLabel: "Oct 25 – Nov 2",
    description: "Warm amber and copper leaves drifting slowly across the screen.",
  },
];

export const DEFAULT_SEASONAL_EFFECTS_CONFIG: SeasonalEffectsConfig = {
  enabled: true,
  intensity: "subtle",
  pauseOnChart: true,
  effects: {
    christmas_snow: true,
    new_year_fireworks: true,
    spring_blossom: true,
    vesak_lanterns: true,
    autumn_leaves: true,
  },
};

const STORAGE_KEY = "candlemind_seasonal_effects_v1";
export const SEASONAL_CONFIG_EVENT = "candlemind:seasonal-config-updated";
export const SEASONAL_PREVIEW_EVENT = "candlemind:seasonal-preview";

export function readSeasonalEffectsConfig(): SeasonalEffectsConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SEASONAL_EFFECTS_CONFIG, effects: { ...DEFAULT_SEASONAL_EFFECTS_CONFIG.effects } };
    const parsed = JSON.parse(raw) as Partial<SeasonalEffectsConfig>;
    return {
      enabled:
        typeof parsed.enabled === "boolean"
          ? parsed.enabled
          : DEFAULT_SEASONAL_EFFECTS_CONFIG.enabled,
      intensity:
        parsed.intensity === "festive" || parsed.intensity === "subtle"
          ? parsed.intensity
          : DEFAULT_SEASONAL_EFFECTS_CONFIG.intensity,
      pauseOnChart:
        typeof parsed.pauseOnChart === "boolean"
          ? parsed.pauseOnChart
          : DEFAULT_SEASONAL_EFFECTS_CONFIG.pauseOnChart,
      effects: {
        ...DEFAULT_SEASONAL_EFFECTS_CONFIG.effects,
        ...(parsed.effects ?? {}),
      },
    };
  } catch {
    return {
      ...DEFAULT_SEASONAL_EFFECTS_CONFIG,
      effects: { ...DEFAULT_SEASONAL_EFFECTS_CONFIG.effects },
    };
  }
}

export function writeSeasonalEffectsConfig(cfg: SeasonalEffectsConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    window.dispatchEvent(
      new CustomEvent<SeasonalEffectsConfig>(SEASONAL_CONFIG_EVENT, {
        detail: cfg,
      })
    );
  } catch {
    // ignore storage quota / private mode errors
  }
}

export function triggerSeasonalPreview(
  effectId: SeasonalEffectId,
  durationMs = 8000
): void {
  window.dispatchEvent(
    new CustomEvent<{ effectId: SeasonalEffectId; durationMs: number }>(
      SEASONAL_PREVIEW_EVENT,
      { detail: { effectId, durationMs } }
    )
  );
}

/**
 * Checks whether a seasonal event falls on the provided local calendar date.
 */
export function isSeasonalEffectInDateWindow(
  id: SeasonalEffectId,
  date: Date = new Date()
): boolean {
  const month = date.getMonth() + 1; // 1..12
  const day = date.getDate(); // 1..31

  switch (id) {
    case "christmas_snow":
      return month === 12 && day >= 20 && day <= 28;
    case "new_year_fireworks":
      return (month === 12 && day === 31) || (month === 1 && day <= 3);
    case "spring_blossom":
      return month === 2 && day >= 13 && day <= 16;
    case "vesak_lanterns":
      return month === 5;
    case "autumn_leaves":
      return (month === 10 && day >= 25) || (month === 11 && day <= 2);
    default:
      return false;
  }
}

/**
 * Resolves which seasonal animation (if any) should be active right now.
 */
export function resolveActiveSeasonalEffect(
  config: SeasonalEffectsConfig,
  date: Date = new Date()
): SeasonalEffectId | null {
  if (!config.enabled) return null;
  for (const meta of SEASONAL_EFFECT_CATALOG) {
    if (config.effects[meta.id] && isSeasonalEffectInDateWindow(meta.id, date)) {
      return meta.id;
    }
  }
  return null;
}
