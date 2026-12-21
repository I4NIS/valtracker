import "../styles/teammates.css";
import { useState } from "react";
import { Art } from "../components/GameArt";
import { Icon } from "../components/Icon";
import { SeasonPicker } from "../components/SeasonPicker";
import { repeat, SkeletonBlock, SkeletonGroup, SkeletonLine } from "../components/Skeleton";
import { SortHeader } from "../components/SortHeader";
import type { Account } from "../lib/api";
import { agentIcon } from "../lib/assets";
import { fmt, pct, playtime, signed, timeAgo, tradeWindowText } from "../lib/format";
import { cardArt, mapArt } from "../lib/gameAssets";
import { t } from "../lib/i18n";
import { useQuery } from "../lib/query";
import { defaultSeason, queries } from "../lib/queries";
import { useSort, type SortColumns } from "../lib/sort";
import type { Played, SharedGame, Tally, Teammate, TeammateReport } from "../lib/teammates";
import { useViewport } from "../lib/viewport";

type Props = {
  account: Account;
  refreshKey: number;
  onOpenMatch: (matchId: string) => void;
};

const TWO_PANES = 1180;
const MIN_SAMPLE = 5;
const GAME_PAGE = 8;
const NO_TEAMMATES: Teammate[] = [];

const COLUMNS: SortColumns<Teammate> = {
  name: { value: (mate) => mate.name },
  matches: { value: (mate) => mate.me.matches },
  win: { value: (mate) => mate.me.winPct },
  rr: { value: (mate) => (mate.rrMatches > 0 ? mate.rrNet : null) },
  last: { value: (mate) => mate.games[0]?.startedAt, first: "desc" },
};

const PLAYED_COLUMNS: SortColumns<Played> = {
  name: { value: (entry) => entry.name },
  matches: { value: (entry) => entry.matches },
  win: { value: (entry) => entry.winPct },
};

const GAME_COLUMNS: SortColumns<SharedGame> = {
  date: { value: (game) => game.startedAt, first: "desc" },
  result: { value: (game) => (game.won ? 100 : -100) + game.roundsWon - game.roundsLost },
  me: { value: (game) => game.myKills / Math.max(1, game.myDeaths) },
  them: { value: (game) => game.kills / Math.max(1, game.deaths) },
};

const matchCount = (count: number) => t(`${fmt(count)} ${count > 1 ? "matchs" : "match"}`, `${fmt(count)} ${count === 1 ? "match" : "matches"}`);
const record = (tally: Tally) => t(`${tally.wins} V ${tally.losses} D`, `${tally.wins} W ${tally.losses} L`);
const winTone = (value: number, matches: number) => (matches < MIN_SAMPLE ? "" : value >= 50 ? "win" : "bad");
const rrTone = (value: number) => (value > 0 ? "win" : value < 0 ? "bad" : "");

let remembered: string | null = null;

export function Teammates({ account, onOpenMatch }: Props) {
  const [season, setSeason] = useState<string | null | undefined>(() => defaultSeason(account.puuid));
  const query = useQuery(season === undefined ? null : queries.teammates(account.puuid, season));
  const data = query.data ?? null;
  const [picked, setPicked] = useState<string | null>(remembered);
  const wide = useViewport().width >= TWO_PANES;
  const table = useSort("teammates", data?.teammates ?? NO_TEAMMATES, COLUMNS, { key: "matches", dir: "desc" });
  const chosen = data?.teammates.find((mate) => mate.puuid === picked) ?? null;
  const shown = chosen ?? (wide ? (table.rows[0] ?? null) : null);

  const pick = (puuid: string | null) => {
    remembered = puuid;
    setPicked(puuid);
  };

  return (
    <div className="content teammates">
      <header className="page-head">
        <div className="page-head-title">
          <h1 className="title">{t("Coéquipiers", "Teammates")}</h1>
          <span className="faint">{t("Les joueurs qui étaient dans ton groupe", "The players who were in your party")}</span>
        </div>
        <SeasonPicker puuid={account.puuid} value={season} onChange={setSeason} />
      </header>

      {query.error && !data && <p className="form-error">{query.error}</p>}
      {!data && !query.error && <TeammatesSkeleton />}
      {data && data.teammates.length === 0 && (
        <div className="empty">{t("Aucun match en groupe sur cette période.", "No match in a party in this period.")}</div>
      )}
      {data && data.teammates.length > 0 && (
        <>
          {(wide || !shown) && <SoloOrGroup data={data} />}
          <div className={`teammates-layout${wide ? " wide" : ""}`}>
            {(wide || !shown) && (
              <div className="teammates-table">
                <div className="mate-row head">
                  <span />
                  <SortHeader table={table} column="name">{t("Joueur", "Player")}</SortHeader>
                  <SortHeader table={table} column="matches">{t("Matchs", "Matches")}</SortHeader>
                  <SortHeader table={table} column="win">{t("Victoires", "Win rate")}</SortHeader>
                  <SortHeader table={table} column="rr">RR</SortHeader>
                  <SortHeader table={table} column="last">{t("Dernier match", "Last match")}</SortHeader>
                </div>
                {table.rows.map((mate) => (
                  <button
                    key={mate.puuid}
                    type="button"
                    className={`mate-row${wide && shown?.puuid === mate.puuid ? " active" : ""}`}
                    aria-pressed={shown?.puuid === mate.puuid}
                    onClick={() => pick(mate.puuid)}
                  >
                    <Portrait mate={mate} size={36} />
                    <span className="stack" style={{ gap: 0, minWidth: 0 }}>
                      <strong className="ellipsis">{mate.name || t("Inconnu", "Unknown")}</strong>
                      <span className="faint ellipsis mate-small">#{mate.tag}</span>
                    </span>
                    <span>{fmt(mate.me.matches)}</span>
                    <strong className={winTone(mate.me.winPct, mate.me.matches)}>{pct(mate.me.winPct, 0)}</strong>
                    <span className={rrTone(mate.rrNet)}>{mate.rrMatches > 0 ? signed(mate.rrNet) : "-"}</span>
                    <span className="faint ellipsis">{timeAgo(mate.games[0]?.startedAt)}</span>
                  </button>
                ))}
              </div>
            )}
            {shown && (
              <div className="stack" style={{ gap: 12, minWidth: 0 }}>
                {!wide && (
                  <button type="button" className="back-btn" onClick={() => pick(null)}>
                    <Icon name="arrowRight" size={16} strokeWidth={2} className="flip" />
                    {t("Tous les coéquipiers", "All teammates")}
                  </button>
                )}
                <Detail key={`${shown.puuid}-${season ?? "all"}`} mate={shown} windowMs={data.tradeWindowMs} onOpenMatch={onOpenMatch} />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Portrait({ mate, size }: { mate: Teammate; size: number }) {
  const agent = <Art src={agentIcon(mate.agents[0]?.id)} width={size} height={size} alt="" className="mate-portrait" />;
  return <Art src={cardArt(mate.card)} width={size} height={size} alt="" className="mate-portrait" fallback={agent} />;
}

function SoloOrGroup({ data }: { data: TeammateReport }) {
  return (
    <div className="mate-split">
      {[
        { label: t("En groupe", "In a party"), tally: data.group },
        { label: t("En solo", "Solo"), tally: data.solo },
      ].map(({ label, tally }) => (
        <div className="mate-split-side" key={label}>
          <span className="label">{label}</span>
          <strong className={winTone(tally.winPct, tally.matches)}>{tally.matches > 0 ? pct(tally.winPct, 0) : "-"}</strong>
          <span className="faint">
            {matchCount(tally.matches)}
            {tally.matches > 0 && `, ${record(tally)}, ACS ${fmt(tally.acs)}, K/D ${fmt(tally.kd, 2)}`}
          </span>
        </div>
      ))}
    </div>
  );
}

function Detail({ mate, windowMs, onOpenMatch }: { mate: Teammate; windowMs: number; onOpenMatch: (matchId: string) => void }) {
  const { me, them, trades } = mate;
  const name = mate.name || t("Inconnu", "Unknown");
  return (
    <section className="panel mate-detail" aria-label={name}>
      <header className="mate-detail-head">
        <Portrait mate={mate} size={64} />
        <div className="stack" style={{ gap: 2, minWidth: 0 }}>
          <h2 className="mate-name ellipsis">
            {name} <span className="faint">#{mate.tag}</span>
          </h2>
          <span className="muted">
            {matchCount(me.matches)}, {record(me)}
            {mate.playedMs > 0 && t(`, ${playtime(mate.playedMs)} de jeu ensemble`, `, ${playtime(mate.playedMs)} played together`)}
          </span>
        </div>
      </header>

      <div className="mate-figures">
        <Figure label={t("Victoires", "Win rate")} value={pct(me.winPct, 0)} tone={winTone(me.winPct, me.matches)} />
        <Figure label={t("Ton RR ensemble", "Your RR together")} value={mate.rrMatches > 0 ? signed(mate.rrNet) : "-"} tone={rrTone(mate.rrNet)} />
        <Figure label={t("ACS toi / ami", "ACS you / friend")} value={`${fmt(me.acs)} / ${fmt(them.acs)}`} />
        <Figure label={t("K/D toi / ami", "K/D you / friend")} value={`${fmt(me.kd, 2)} / ${fmt(them.kd, 2)}`} />
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <div className="section-head">
          <h3 className="mate-title">{t("Qui venge qui", "Who trades whom")}</h3>
          <span className="faint">
            {t(`Tueur éliminé ${tradeWindowText(windowMs)}, quand l'autre était en vie`, `Killer killed ${tradeWindowText(windowMs)}, while the other was alive`)}
          </span>
        </div>
        <div className="mate-trades">
          <Trade label={t(`${name} a vengé tes morts`, `${name} traded your deaths`)} part={trades.mineTraded} total={trades.mine} />
          <Trade label={t("Tu as vengé ses morts", "You traded their deaths")} part={trades.theirsTraded} total={trades.theirs} />
        </div>
      </div>

      <div className="mate-tables">
        <PlayedTable id="mate-maps" title={t("Vos maps", "Your maps")} rows={mate.maps} image={(entry) => mapArt(entry.id, "listviewicon")} wideImage />
        <PlayedTable id="mate-agents" title={t("Ses agents avec toi", "Their agents with you")} rows={mate.agents} image={(entry) => agentIcon(entry.id)} />
      </div>

      <Games games={mate.games} name={name} onOpenMatch={onOpenMatch} />
    </section>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="stack" style={{ gap: 2 }}>
      <span className="label">{label}</span>
      <strong className={`mate-figure ${tone ?? ""}`}>{value}</strong>
    </div>
  );
}

function Trade({ label, part, total }: { label: string; part: number; total: number }) {
  const share = total > 0 ? (part * 100) / total : 0;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row between" style={{ gap: 12 }}>
        <span className="ellipsis">{label}</span>
        <strong>{total > 0 ? pct(share, 0) : "-"}</strong>
      </div>
      <div className="bar" aria-hidden="true">
        <span style={{ width: `${share}%` }} />
      </div>
      <span className="faint mate-small">{t(`${fmt(part)} sur ${fmt(total)} morts`, `${fmt(part)} of ${fmt(total)} deaths`)}</span>
    </div>
  );
}

type PlayedProps = { id: string; title: string; rows: Played[]; image: (entry: Played) => string | undefined; wideImage?: boolean };

function PlayedTable({ id, title, rows, image, wideImage }: PlayedProps) {
  const table = useSort(id, rows, PLAYED_COLUMNS, { key: "matches", dir: "desc" });
  const width = wideImage ? 40 : 28;
  return (
    <div className="stack" style={{ gap: 6, minWidth: 0 }}>
      <h3 className="mate-title">{title}</h3>
      <div>
        <div className={`mate-played head${wideImage ? " map" : ""}`}>
          <span />
          <SortHeader table={table} column="name">{t("Nom", "Name")}</SortHeader>
          <SortHeader table={table} column="matches">{t("Matchs", "Matches")}</SortHeader>
          <SortHeader table={table} column="win">{t("Victoires", "Win rate")}</SortHeader>
        </div>
        {table.rows.map((entry) => (
          <div className={`mate-played${wideImage ? " map" : ""}`} key={entry.id ?? entry.name}>
            <Art src={image(entry)} width={width} height={28} alt="" className="mate-thumb" />
            <span className="ellipsis">{entry.name}</span>
            <span className="muted">{fmt(entry.matches)}</span>
            <strong className={winTone(entry.winPct, entry.matches)}>{pct(entry.winPct, 0)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function Games({ games, name, onOpenMatch }: { games: SharedGame[]; name: string; onOpenMatch: (matchId: string) => void }) {
  const [visible, setVisible] = useState(GAME_PAGE);
  const table = useSort("mate-games", games, GAME_COLUMNS, { key: "date", dir: "desc" });
  return (
    <div className="stack" style={{ gap: 6 }}>
      <h3 className="mate-title">{t("Vos matchs", "Your matches")}</h3>
      <div>
        <div className="mate-game head">
          <SortHeader table={table} column="date">{t("Match", "Match")}</SortHeader>
          <SortHeader table={table} column="result">{t("Résultat", "Result")}</SortHeader>
          <SortHeader table={table} column="me">{t("Toi", "You")}</SortHeader>
          <SortHeader table={table} column="them">{name}</SortHeader>
        </div>
        {table.rows.slice(0, visible).map((game) => (
          <button type="button" className="mate-game" key={game.matchId} onClick={() => onOpenMatch(game.matchId)}>
            <span className="stack" style={{ gap: 0, minWidth: 0 }}>
              <strong className="ellipsis">{game.mapName ?? t("Map inconnue", "Unknown map")}</strong>
              <span className="faint ellipsis mate-small">{timeAgo(game.startedAt)}</span>
            </span>
            <strong className={game.won ? "win" : game.roundsWon === game.roundsLost ? "muted" : "bad"}>
              {game.roundsWon}-{game.roundsLost}
            </strong>
            <Score agent={game.myAgent} kills={game.myKills} deaths={game.myDeaths} />
            <Score agent={game.agent} kills={game.kills} deaths={game.deaths} />
          </button>
        ))}
      </div>
      {games.length > visible && (
        <button type="button" className="chip" style={{ alignSelf: "center" }} onClick={() => setVisible((count) => count + GAME_PAGE * 2)}>
          {t("Afficher plus", "Show more")}
        </button>
      )}
    </div>
  );
}

function Score({ agent, kills, deaths }: { agent: string | null; kills: number; deaths: number }) {
  return (
    <span className="mate-score">
      <Art src={agentIcon(agent)} width={24} height={24} alt="" className="mate-thumb" />
      {kills} / {deaths}
    </span>
  );
}

function TeammatesSkeleton() {
  return (
    <SkeletonGroup className="stack" style={{ gap: 20 }} label={t("Chargement de tes coéquipiers", "Loading your teammates")}>
      <div className="mate-split">
        {repeat(2, (index) => (
          <div className="mate-split-side" key={index}>
            <SkeletonLine width={80} size={12} />
            <SkeletonLine width={64} size={26} />
          </div>
        ))}
      </div>
      <div className="stack" style={{ gap: 8 }}>
        {repeat(7, (index) => (
          <SkeletonBlock key={index} height={48} radius={10} />
        ))}
      </div>
    </SkeletonGroup>
  );
}
