import { useEffect, useMemo, useState } from "react";
import type { RosterEntry, RoundEvent } from "../lib/api";
import { agentIcon } from "../lib/assets";
import { clock } from "../lib/format";
import { t } from "../lib/i18n";
import { rotatePoint, rotationStyle } from "../lib/minimap";
import { buildFrames, stepDelay } from "../lib/replay";
import { Art, fadeIn, SpikeGlyph } from "./GameArt";
import { Icon } from "./Icon";

const SPEEDS = [1, 2];

const pctOf = (value: number) => `${value * 100}%`;

type Props = {
  events: RoundEvent[];
  roster: RosterEntry[];
  minimap: string | null;
  rotation: number;
  step: number;
  onStep: (step: number) => void;
  describe: (event: RoundEvent) => string;
};

export function RoundReplay({ events, roster, minimap, rotation, step, onStep, describe }: Props) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(SPEEDS[0]);
  const frames = useMemo(() => buildFrames(events, roster), [events, roster]);
  const last = events.length - 1;
  const event = events[step];
  const frame = frames[step];

  useEffect(() => {
    if (!playing) return;
    if (step >= last) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => onStep(step + 1), stepDelay(events, step, speed));
    return () => window.clearTimeout(timer);
  }, [playing, step, last, speed, events, onStep]);

  const move = (next: number) => {
    setPlaying(false);
    onStep(Math.max(0, Math.min(last, next)));
  };

  const toggle = () => {
    if (!playing && step >= last) onStep(0);
    setPlaying(!playing);
  };

  const at = event.position ? rotatePoint(event.position, rotation) : null;
  const from = event.kind === "kill" && event.actorPosition ? rotatePoint(event.actorPosition, rotation) : null;
  const spike = frame.spike ? rotatePoint(frame.spike, rotation) : null;

  return (
    <div className="stack" style={{ gap: 10, minWidth: 0 }}>
      <div className="minimap round-map round-replay">
        {minimap && <img src={minimap} alt={t("Minimap", "Minimap")} width={1024} height={1024} decoding="async" {...fadeIn} style={rotationStyle(rotation)} />}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {from && at && (
            <line key={step} className={`replay-shot ${event.actorAlly ? "ally" : "enemy"} on`} x1={from.x * 100} y1={from.y * 100} x2={at.x * 100} y2={at.y * 100} />
          )}
        </svg>
        {spike && (
          <span className="replay-spike" style={{ left: pctOf(spike.x), top: pctOf(spike.y) }} title="Spike">
            <SpikeGlyph size={16} />
          </span>
        )}
        {frame.tokens.map((token) => {
          const player = roster[token.slot];
          if (!player) return null;
          const spot = rotatePoint(token, rotation);
          const who = player.me ? t("Toi", "You") : player.name;
          const hit = token.dead && event.targetSlot === token.slot;
          return (
            <span
              key={token.slot}
              className={`round-map-player replay-token ${player.ally ? "ally" : "enemy"}${player.me ? " me" : ""}${token.dead ? " dead" : ""}${hit ? " hit" : ""}`}
              style={{ left: pctOf(spot.x), top: pctOf(spot.y) }}
              title={token.dead ? t(`${who}, mort`, `${who}, dead`) : who}
            >
              <Art src={agentIcon(player.agentId)} width={22} height={22} alt="" eager />
              {token.dead && (
                <span className="replay-cross">
                  <Icon name="close" size={14} strokeWidth={3} />
                </span>
              )}
            </span>
          );
        })}
      </div>

      <div className="replay-now" aria-live="polite">
        <span className="faint">{clock(event.timeS)}</span>
        <strong className="ellipsis">{describe(event)}</strong>
        <span className="replay-count" title={t("Joueurs en vie", "Players alive")}>
          <b className="ally-text">{frame.allies}</b> {t("contre", "vs")} <b className="enemy-text">{frame.enemies}</b>
        </span>
      </div>

      <div className="replay-bar">
        <button type="button" className="icon-btn" onClick={() => move(step - 1)} disabled={step === 0} aria-label={t("Action précédente", "Previous event")}>
          <Icon name="arrowRight" size={16} className="flip" />
        </button>
        <button type="button" className="icon-btn replay-play" onClick={toggle} aria-label={playing ? t("Pause", "Pause") : t("Lecture", "Play")}>
          <Icon name={playing ? "pause" : "play"} size={18} />
        </button>
        <button type="button" className="icon-btn" onClick={() => move(step + 1)} disabled={step >= last} aria-label={t("Action suivante", "Next event")}>
          <Icon name="arrowRight" size={16} />
        </button>
        <input
          type="range"
          min={0}
          max={last}
          value={step}
          onChange={(change) => move(Number(change.target.value))}
          aria-label={t("Position dans le round", "Position in the round")}
          aria-valuetext={`${clock(event.timeS)}, ${describe(event)}`}
        />
        <button type="button" className="chip" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} aria-label={t("Vitesse de lecture", "Playback speed")}>
          x{speed}
        </button>
      </div>
      <span className="faint replay-note">
        {t(
          "Les positions sont relevées à chaque kill. Entre deux relevés, le trajet n'est pas connu : les joueurs glissent en ligne droite.",
          "Positions are recorded at each kill. Between two records the path is unknown: players slide in a straight line.",
        )}
      </span>
    </div>
  );
}
