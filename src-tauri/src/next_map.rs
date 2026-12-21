use rusqlite::{Connection, params};
use serde::Serialize;

use crate::error::AppResult;
use crate::reports::Report;
use crate::state::AppState;

const COMPETITIVE: &str = "competitive";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapDraw {
    pub season: Option<String>,
    pub map_id: Option<String>,
    pub map_name: Option<String>,
}

pub fn draws(conn: &Connection, puuid: &str) -> AppResult<Vec<MapDraw>> {
    let mut stmt = conn.prepare(
        "SELECT m.season_short, m.map_id, m.map_name
         FROM match_players p JOIN matches m ON m.match_id = p.match_id
         WHERE p.puuid = ?1 AND m.queue = ?2
         ORDER BY m.started_at",
    )?;
    let draws = stmt
        .query_map(params![puuid, COMPETITIVE], |row| Ok(MapDraw { season: row.get(0)?, map_id: row.get(1)?, map_name: row.get(2)? }))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(draws)
}

#[tauri::command(async)]
pub fn get_map_draws(state: tauri::State<'_, AppState>, puuid: String) -> AppResult<tauri::ipc::Response> {
    Report::MapDraws.serve(&state, &puuid)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_my_competitive_maps_from_oldest_to_newest() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE matches (match_id TEXT, started_at TEXT, season_short TEXT, map_id TEXT, map_name TEXT, queue TEXT);
             CREATE TABLE match_players (match_id TEXT, puuid TEXT);
             INSERT INTO matches VALUES ('b', '2026-01-02', 'e1', 'bind', 'Bind', 'competitive'), ('a', '2026-01-01', 'e1', 'ascent', 'Ascent', 'competitive'),
               ('c', '2026-01-03', 'e1', 'haven', 'Haven', 'deathmatch'), ('d', '2026-01-04', 'e1', 'split', 'Split', 'competitive');
             INSERT INTO match_players VALUES ('a', 'me'), ('b', 'me'), ('c', 'me'), ('d', 'other');",
        )
        .unwrap();
        let names: Vec<Option<String>> = draws(&conn, "me").unwrap().into_iter().map(|draw| draw.map_name).collect();
        assert_eq!(names, [Some("Ascent".into()), Some("Bind".into())]);
    }
}
