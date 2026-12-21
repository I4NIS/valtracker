import { invoke } from "@tauri-apps/api/core";

export type Tally = { matches: number; wins: number; losses: number; winPct: number; acs: number; kd: number };

export type Played = { id: string | null; name: string; matches: number; wins: number; winPct: number };

export type SharedGame = {
  matchId: string;
  startedAt: string;
  mapId: string | null;
  mapName: string | null;
  won: boolean;
  roundsWon: number;
  roundsLost: number;
  myAgent: string | null;
  myKills: number;
  myDeaths: number;
  agent: string | null;
  kills: number;
  deaths: number;
};

export type Trades = { mine: number; mineTraded: number; theirs: number; theirsTraded: number };

export type Teammate = {
  puuid: string;
  name: string;
  tag: string;
  card: string | null;
  playedMs: number;
  rrNet: number;
  rrMatches: number;
  me: Tally;
  them: Tally;
  trades: Trades;
  maps: Played[];
  agents: Played[];
  games: SharedGame[];
};

export type TeammateReport = { solo: Tally; group: Tally; tradeWindowMs: number; teammates: Teammate[] };

export const getTeammates = (puuid: string, season: string | null) => invoke<TeammateReport>("get_teammates", { puuid, season });
