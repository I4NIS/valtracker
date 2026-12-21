import type { Position, RosterEntry, RoundEvent } from "./api";

export type Token = { slot: number; x: number; y: number; dead: boolean };

export type Frame = { tokens: Token[]; allies: number; enemies: number; spike: Position | null };

export const hasReplay = (events: RoundEvent[]) => events.some((event) => (event.track?.length ?? 0) > 0);

export function buildFrames(events: RoundEvent[], roster: RosterEntry[]): Frame[] {
  const spots = new Map<number, Position>();
  let alive = new Set(roster.map((_, slot) => slot));
  let spike: Position | null = null;
  return events.map((event) => {
    if (event.track?.length) {
      alive = new Set(event.track.map(([slot]) => slot));
      event.track.forEach(([slot, x, y]) => spots.set(slot, { x, y }));
    }
    if (event.kind === "kill" && event.targetSlot != null) {
      alive.delete(event.targetSlot);
      if (event.position) spots.set(event.targetSlot, event.position);
    }
    if (event.kind === "plant") spike = event.position ?? null;
    return {
      tokens: [...spots].map(([slot, spot]) => ({ slot, ...spot, dead: !alive.has(slot) })).sort((a, b) => a.slot - b.slot),
      allies: [...alive].filter((slot) => roster[slot]?.ally).length,
      enemies: [...alive].filter((slot) => roster[slot] && !roster[slot].ally).length,
      spike,
    };
  });
}

export function stepDelay(events: RoundEvent[], step: number, speed: number): number {
  const gap = ((events[step + 1]?.timeS ?? 0) - events[step].timeS) * 1000;
  return Math.min(2600, Math.max(1100, gap / 4)) / speed;
}
