use rusqlite::{Connection, params};
use serde::Serialize;
use std::collections::HashMap;

use crate::error::AppResult;
use crate::game::{self, Game};
use crate::thresholds::Thresholds;

const COMPETITIVE: &str = "competitive";

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tally {
    pub matches: i64,
    pub wins: i64,
    pub losses: i64,
    pub win_pct: f64,
    pub acs: f64,
    pub kd: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Played {
    pub id: Option<String>,
    pub name: String,
    pub matches: i64,
    pub wins: i64,
    pub win_pct: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedGame {
    pub match_id: String,
    pub started_at: String,
    pub map_id: Option<String>,
    pub map_name: Option<String>,
    pub won: bool,
    pub rounds_won: i64,
    pub rounds_lost: i64,
    pub my_agent: Option<String>,
    pub my_kills: i64,
    pub my_deaths: i64,
    pub agent: Option<String>,
    pub kills: i64,
    pub deaths: i64,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Trades {
    pub mine: i64,
    pub mine_traded: i64,
    pub theirs: i64,
    pub theirs_traded: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Teammate {
    pub puuid: String,
    pub name: String,
    pub tag: String,
    pub card: Option<String>,
    pub played_ms: i64,
    pub rr_net: i64,
    pub rr_matches: i64,
    pub me: Tally,
    pub them: Tally,
    pub trades: Trades,
    pub maps: Vec<Played>,
    pub agents: Vec<Played>,
    pub games: Vec<SharedGame>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TeammateReport {
    pub solo: Tally,
    pub group: Tally,
    pub trade_window_ms: i64,
    pub teammates: Vec<Teammate>,
}

fn ratio(part: f64, total: f64) -> f64 {
    if total > 0.0 { part / total } else { 0.0 }
}

#[derive(Default, Clone, Copy)]
struct Line {
    score: i64,
    kills: i64,
    deaths: i64,
}

#[derive(Default)]
struct Sum {
    matches: i64,
    wins: i64,
    draws: i64,
    rounds: i64,
    line: Line,
}

impl Sum {
    fn add(&mut self, won: bool, draw: bool, rounds: i64, line: Line) {
        self.matches += 1;
        self.wins += won as i64;
        self.draws += draw as i64;
        self.rounds += rounds;
        self.line.score += line.score;
        self.line.kills += line.kills;
        self.line.deaths += line.deaths;
    }

    fn finish(&self) -> Tally {
        Tally {
            matches: self.matches,
            wins: self.wins,
            losses: self.matches - self.wins - self.draws,
            win_pct: ratio(self.wins as f64 * 100.0, self.matches as f64),
            acs: ratio(self.line.score as f64, self.rounds as f64),
            kd: ratio(self.line.kills as f64, self.line.deaths as f64),
        }
    }
}

#[derive(Default)]
struct Acc {
    name: String,
    tag: String,
    card: Option<String>,
    played_ms: i64,
    rr_net: i64,
    rr_matches: i64,
    me: Sum,
    them: Sum,
    trades: Trades,
    maps: HashMap<String, Played>,
    agents: HashMap<String, Played>,
    games: Vec<SharedGame>,
}

struct Partner {
    puuid: String,
    card: Option<String>,
    trades: Trades,
}

fn trades(game: &Game, me: &str, mate: &str, team: &str, window_ms: i64) -> Trades {
    let mut trades = Trades::default();
    for death in game.kills.iter() {
        let (Some(victim), Some(killer)) = (death.victim.puuid.get(), death.killer.puuid.get()) else {
            continue;
        };
        let partner = if victim == me {
            mate
        } else if victim == mate {
            me
        } else {
            continue;
        };
        if game.player(killer).and_then(|player| player.team_id.get()).is_none_or(|side| side == team) {
            continue;
        }
        let (round, time) = (death.round(), death.time());
        let in_round = || game.kills.iter().filter(move |kill| kill.round() == round);
        if in_round().any(|kill| kill.victim.puuid.get() == Some(partner) && kill.time() <= time) {
            continue;
        }
        let traded = in_round().any(|kill| {
            kill.killer.puuid.get() == Some(partner) && kill.victim.puuid.get() == Some(killer) && (0..=window_ms).contains(&(kill.time() - time))
        });
        if victim == me {
            trades.mine += 1;
            trades.mine_traded += traded as i64;
        } else {
            trades.theirs += 1;
            trades.theirs_traded += traded as i64;
        }
    }
    trades
}

fn partners(game: &Game, puuid: &str, window_ms: i64) -> Vec<Partner> {
    let Some(me) = game.player(puuid) else {
        return Vec::new();
    };
    let (Some(team), Some(party)) = (me.team_id.get(), me.party_id.get().filter(|party| !party.is_empty())) else {
        return Vec::new();
    };
    game.players
        .iter()
        .filter(|player| player.team_id.get() == Some(team) && player.party_id.get() == Some(party))
        .filter_map(|player| {
            let id = player.puuid.get().filter(|id| *id != puuid)?;
            Some(Partner {
                puuid: id.to_string(),
                card: player.customization.card.get().filter(|card| !card.is_empty()).map(str::to_string),
                trades: trades(game, puuid, id, team, window_ms),
            })
        })
        .collect()
}

fn count(list: &mut HashMap<String, Played>, id: Option<String>, name: Option<String>, won: bool) {
    let Some(key) = id.clone().or_else(|| name.clone()) else {
        return;
    };
    let entry = list
        .entry(key)
        .or_insert_with(|| Played { id, name: name.unwrap_or_default(), matches: 0, wins: 0, win_pct: 0.0 });
    entry.matches += 1;
    entry.wins += won as i64;
}

fn ranked(list: HashMap<String, Played>) -> Vec<Played> {
    let mut list: Vec<Played> =
        list.into_values().map(|entry| Played { win_pct: ratio(entry.wins as f64 * 100.0, entry.matches as f64), ..entry }).collect();
    list.sort_by(|a, b| b.matches.cmp(&a.matches).then(b.wins.cmp(&a.wins)).then(a.name.cmp(&b.name)));
    list
}

pub fn report(conn: &Connection, puuid: &str, season: Option<&str>) -> AppResult<TeammateReport> {
    collect(conn, puuid, season, Thresholds::load(conn)?.trade_window_ms)
}

fn collect(conn: &Connection, puuid: &str, season: Option<&str>, window_ms: i64) -> AppResult<TeammateReport> {
    let mut stmt = conn.prepare(
        "SELECT m.match_id, m.started_at, m.map_id, m.map_name, m.rounds, COALESCE(m.game_length_ms, 0), p.won, p.rounds_won, p.rounds_lost,
                p.score, p.kills, p.deaths, p.agent_id, h.last_change, m.raw
         FROM match_players p JOIN matches m ON m.match_id = p.match_id
         LEFT JOIN mmr_history h ON h.puuid = p.puuid AND h.match_id = p.match_id
         WHERE p.puuid = ?1 AND m.queue = ?2 AND (?3 IS NULL OR m.season_short = ?3)
         ORDER BY m.started_at DESC",
    )?;
    let mut mate_stmt = conn.prepare(
        "SELECT COALESCE(name, ''), COALESCE(tag, ''), agent_id, agent_name, score, kills, deaths
         FROM match_players WHERE match_id = ?1 AND puuid = ?2",
    )?;
    let mut rows = stmt.query(params![puuid, COMPETITIVE, season])?;
    let (mut solo, mut group) = (Sum::default(), Sum::default());
    let mut mates: HashMap<String, Acc> = HashMap::new();
    while let Some(row) = rows.next()? {
        let raw = row.get_ref(14)?.as_bytes().map_err(rusqlite::Error::from)?;
        let Some(party) = game::with_game(raw, |game| partners(game, puuid, window_ms)) else {
            continue;
        };
        let match_id: String = row.get(0)?;
        let map_id: Option<String> = row.get(2)?;
        let map_name: Option<String> = row.get(3)?;
        let rounds: i64 = row.get(4)?;
        let (won, rounds_won, rounds_lost): (bool, i64, i64) = (row.get(6)?, row.get(7)?, row.get(8)?);
        let draw = !won && rounds_won == rounds_lost;
        let mine = Line { score: row.get(9)?, kills: row.get(10)?, deaths: row.get(11)? };
        if party.is_empty() {
            solo.add(won, draw, rounds, mine);
            continue;
        }
        group.add(won, draw, rounds, mine);
        for partner in party {
            let found = mate_stmt.query_row(params![match_id, partner.puuid], |mate| {
                Ok((
                    mate.get::<_, String>(0)?,
                    mate.get::<_, String>(1)?,
                    mate.get::<_, Option<String>>(2)?,
                    mate.get::<_, Option<String>>(3)?,
                    Line { score: mate.get(4)?, kills: mate.get(5)?, deaths: mate.get(6)? },
                ))
            });
            let Ok((name, tag, agent_id, agent_name, theirs)) = found else {
                continue;
            };
            let acc = mates.entry(partner.puuid).or_default();
            if acc.name.is_empty() {
                (acc.name, acc.tag) = (name, tag);
            }
            if acc.card.is_none() {
                acc.card = partner.card;
            }
            acc.played_ms += row.get::<_, i64>(5)?;
            if let Some(change) = row.get::<_, Option<i64>>(13)? {
                acc.rr_net += change;
                acc.rr_matches += 1;
            }
            acc.me.add(won, draw, rounds, mine);
            acc.them.add(won, draw, rounds, theirs);
            acc.trades.mine += partner.trades.mine;
            acc.trades.mine_traded += partner.trades.mine_traded;
            acc.trades.theirs += partner.trades.theirs;
            acc.trades.theirs_traded += partner.trades.theirs_traded;
            count(&mut acc.maps, map_id.clone(), map_name.clone(), won);
            count(&mut acc.agents, agent_id.clone(), agent_name, won);
            acc.games.push(SharedGame {
                match_id: match_id.clone(),
                started_at: row.get(1)?,
                map_id: map_id.clone(),
                map_name: map_name.clone(),
                won,
                rounds_won,
                rounds_lost,
                my_agent: row.get(12)?,
                my_kills: mine.kills,
                my_deaths: mine.deaths,
                agent: agent_id,
                kills: theirs.kills,
                deaths: theirs.deaths,
            });
        }
    }
    let mut teammates: Vec<Teammate> = mates
        .into_iter()
        .map(|(puuid, acc)| Teammate {
            puuid,
            name: acc.name,
            tag: acc.tag,
            card: acc.card,
            played_ms: acc.played_ms,
            rr_net: acc.rr_net,
            rr_matches: acc.rr_matches,
            me: acc.me.finish(),
            them: acc.them.finish(),
            trades: acc.trades,
            maps: ranked(acc.maps),
            agents: ranked(acc.agents),
            games: acc.games,
        })
        .collect();
    teammates.sort_by(|a, b| b.me.matches.cmp(&a.me.matches).then(b.me.wins.cmp(&a.me.wins)).then(a.puuid.cmp(&b.puuid)));
    Ok(TeammateReport { solo: solo.finish(), group: group.finish(), trade_window_ms: window_ms, teammates })
}

#[tauri::command(async)]
pub fn get_teammates(state: tauri::State<'_, crate::state::AppState>, puuid: String, season: Option<String>) -> AppResult<tauri::ipc::Response> {
    crate::reports::Report::Teammates(season).serve(&state, &puuid)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn player(puuid: &str, team: &str, party: &str) -> Value {
        json!({ "puuid": puuid, "team_id": team, "party_id": party })
    }

    fn kill(round: i64, time: i64, killer: &str, victim: &str) -> Value {
        json!({ "round": round, "time_in_round_in_ms": time, "killer": { "puuid": killer }, "victim": { "puuid": victim } })
    }

    fn sample() -> Value {
        json!({
            "players": [player("me", "Red", "p"), player("mate", "Red", "p"), player("random", "Red", "x"), player("foe", "Blue", "p"), player("foe2", "Blue", "y")],
            "kills": [
                kill(0, 1000, "foe", "me"), kill(0, 4000, "mate", "foe"),
                kill(1, 1000, "foe", "me"), kill(1, 4001, "mate", "foe"),
                kill(2, 1000, "foe", "me"), kill(2, 2000, "random", "foe"),
                kill(3, 1000, "foe2", "mate"), kill(3, 1500, "me", "foe2"), kill(3, 2000, "foe", "me"),
                kill(4, 1000, "random", "me"),
            ],
        })
    }

    #[test]
    fn trades_count_only_the_partner_while_alive() {
        let json = sample().to_string();
        let game = Game::parse(json.as_bytes()).unwrap();
        let party = partners(&game, "me", 3000);
        assert_eq!(party.iter().map(|partner| partner.puuid.as_str()).collect::<Vec<_>>(), ["mate"]);
        let trades = &party[0].trades;
        assert_eq!((trades.mine, trades.mine_traded), (3, 1));
        assert_eq!((trades.theirs, trades.theirs_traded), (1, 1));
    }

    #[test]
    fn splits_solo_and_group_and_sums_each_teammate() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE matches (match_id TEXT, started_at TEXT, map_id TEXT, map_name TEXT, queue TEXT, season_short TEXT, rounds INTEGER, game_length_ms INTEGER, raw BLOB);
             CREATE TABLE match_players (match_id TEXT, puuid TEXT, name TEXT, tag TEXT, agent_id TEXT, agent_name TEXT, score INTEGER, kills INTEGER, deaths INTEGER, won INTEGER, rounds_won INTEGER, rounds_lost INTEGER);
             CREATE TABLE mmr_history (puuid TEXT, match_id TEXT, last_change INTEGER);
             INSERT INTO mmr_history VALUES ('me', 'a', 20), ('me', 'b', -5);",
        )
        .unwrap();
        let solo = json!({ "players": [player("me", "Red", "p"), player("mate", "Red", "q")] });
        for (id, day, season, raw, won, lost) in [("a", 1, "e1", sample(), 13, 7), ("b", 2, "e2", sample(), 12, 12), ("c", 3, "e2", solo, 3, 13)] {
            let win = won > lost;
            conn.execute(
                "INSERT INTO matches VALUES (?1, ?2, 'bind', 'Bind', 'competitive', ?3, 20, 1000, ?4)",
                params![id, format!("2026-01-0{day}"), season, raw.to_string().as_bytes()],
            )
            .unwrap();
            for (puuid, name, score, kills) in [("me", "Moi", 4000, 20), ("mate", if id == "a" { "Ancien" } else { "Ami" }, 5000, 15)] {
                conn.execute(
                    "INSERT INTO match_players VALUES (?1, ?2, ?3, 'EUW', 'jett', 'Jett', ?4, ?5, 10, ?6, ?7, ?8)",
                    params![id, puuid, name, score, kills, win, won, lost],
                )
                .unwrap();
            }
        }
        let all = collect(&conn, "me", None, 3000).unwrap();
        assert_eq!((all.solo.matches, all.solo.losses, all.group.matches), (1, 1, 2));
        assert_eq!(all.teammates.len(), 1);
        let mate = &all.teammates[0];
        assert_eq!((mate.name.as_str(), mate.played_ms, mate.rr_net, mate.rr_matches), ("Ami", 2000, 15, 2));
        assert_eq!((mate.me.matches, mate.me.wins, mate.me.losses), (2, 1, 0));
        assert_eq!((mate.me.kd, mate.them.kd, mate.me.acs, mate.them.acs), (2.0, 1.5, 200.0, 250.0));
        assert_eq!((mate.trades.mine, mate.trades.mine_traded), (6, 2));
        assert_eq!((mate.maps.len(), mate.maps[0].matches, mate.maps[0].win_pct), (1, 2, 50.0));
        assert_eq!(mate.games.iter().map(|game| game.match_id.as_str()).collect::<Vec<_>>(), ["b", "a"]);
        assert_eq!(collect(&conn, "me", Some("e1"), 3000).unwrap().teammates[0].me.matches, 1);
    }
}
