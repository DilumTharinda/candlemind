export const REPLAY_SPEED_STORAGE_KEY = "candlemind_replay_speed";
export const REPLAY_CUSTOM_STEPS_STORAGE_KEY = "candlemind_replay_custom_steps";

export const REPLAY_SPEED_OPTIONS = [
  { value: 10, label: "10x", cadence: "10 upd per 1 sec", intervalMs: 100 },
  { value: 7, label: "7x", cadence: "7 upd per 1 sec", intervalMs: 143 },
  { value: 5, label: "5x", cadence: "5 upd per 1 sec", intervalMs: 200 },
  { value: 3, label: "3x", cadence: "3 upd per 1 sec", intervalMs: 333 },
  { value: 1, label: "1x", cadence: "1 upd per 1 sec", intervalMs: 1000 },
  { value: 0.5, label: "0.5x", cadence: "1 upd per 2 sec", intervalMs: 2000 },
  { value: 0.3, label: "0.3x", cadence: "1 upd per 3 sec", intervalMs: 3333 },
  { value: 0.2, label: "0.2x", cadence: "1 upd per 5 sec", intervalMs: 5000 },
  { value: 0.1, label: "0.1x", cadence: "1 upd per 10 sec", intervalMs: 10000 },
] as const;

export type ReplaySpeed = (typeof REPLAY_SPEED_OPTIONS)[number]["value"];

export type ReplayStepMode =
  | { kind: "bars"; count: number }
  | { kind: "session_close" };

export function getReplayIntervalMs(speed: ReplaySpeed): number {
  return (
    REPLAY_SPEED_OPTIONS.find((opt) => opt.value === speed)?.intervalMs ?? 1000
  );
}

export function readStoredReplaySpeed(): ReplaySpeed {
  try {
    const raw = Number(window.localStorage.getItem(REPLAY_SPEED_STORAGE_KEY));
    const found = REPLAY_SPEED_OPTIONS.find((opt) => opt.value === raw);
    return found ? found.value : 1;
  } catch {
    return 1;
  }
}

export function readStoredCustomSteps(): number[] {
  try {
    const raw = window.localStorage.getItem(REPLAY_CUSTOM_STEPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((n) => Math.floor(Number(n)))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= 500)
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function writeStoredCustomSteps(steps: number[]): void {
  try {
    window.localStorage.setItem(
      REPLAY_CUSTOM_STEPS_STORAGE_KEY,
      JSON.stringify(steps.slice(0, 6))
    );
  } catch {
    // ignore storage errors
  }
}

export function computeNextReplayIndex(
  candles: Array<{ time: number }>,
  currentIndex: number,
  step: ReplayStepMode
): number {
  const total = candles.length;
  if (total === 0) return 0;
  const clamped = Math.max(1, Math.min(total, currentIndex));

  if (step.kind === "bars") {
    return Math.min(total, clamped + Math.max(1, step.count));
  }

  // Advance to the final bar of the current UTC day/session (or next UTC day if already at end)
  const curDay = Math.floor(candles[clamped - 1].time / 86400);
  let targetIdx = clamped;
  for (let i = clamped; i < total; i++) {
    const d = Math.floor(candles[i].time / 86400);
    if (d === curDay) {
      targetIdx = i + 1;
    } else {
      break;
    }
  }
  if (targetIdx > clamped) return Math.min(total, targetIdx);

  // Already at end of curDay -> jump to end of next available UTC day
  if (clamped < total) {
    const nextDay = Math.floor(candles[clamped].time / 86400);
    targetIdx = clamped + 1;
    for (let i = clamped + 1; i < total; i++) {
      if (Math.floor(candles[i].time / 86400) === nextDay) {
        targetIdx = i + 1;
      } else {
        break;
      }
    }
    return Math.min(total, targetIdx);
  }
  return total;
}

export function formatStepLabel(step: ReplayStepMode): string {
  if (step.kind === "session_close") return "Session close";
  return step.count === 1 ? "1 step" : `${step.count} bars`;
}
