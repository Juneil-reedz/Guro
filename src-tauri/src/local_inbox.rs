use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde_json::{json, Value};
use std::io::Write;
use std::path::Path;

use crate::store::{err, Res};

fn open(path: &Path) -> Res<Connection> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(err)?;
    conn.pragma_update(None, "trusted_schema", false).map_err(err)?;
    Ok(conn)
}

pub fn list(path: &Path) -> Res<Value> {
    let conn = open(path)?;
    let mut query = conn.prepare(
        "SELECT sender, id, substr(json_extract(payload, '$.text'), 1, 4000),
                substr(json_extract(payload, '$.attachment.name'), 1, 255)
         FROM inbox ORDER BY rowid DESC LIMIT 100",
    ).map_err(err)?;
    let rows = query.query_map([], |row| {
        Ok(json!({
            "sender": row.get::<_, String>(0)?,
            "id": row.get::<_, String>(1)?,
            "text": row.get::<_, String>(2)?,
            "attachment": row.get::<_, Option<String>>(3)?,
        }))
    }).map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map(Value::from).map_err(err)
}

pub fn save_attachment(path: &Path, sender: &str, id: &str, destination: &Path) -> Res<()> {
    let conn = open(path)?;
    let encoded: Option<String> = conn.query_row(
        "SELECT json_extract(payload, '$.attachment.data') FROM inbox
         WHERE sender = ?1 AND id = ?2 AND length(payload) <= 16777216",
        params![sender, id],
        |row| row.get::<_, Option<String>>(0),
    ).optional().map_err(err)?.flatten();
    let bytes = STANDARD.decode(encoded.ok_or("Attachment unavailable.")?).map_err(err)?;
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(destination).map_err(err)?;
    if let Err(error) = file.write_all(&bytes).and_then(|_| file.sync_all()) {
        drop(file);
        let _ = std::fs::remove_file(destination);
        return Err(err(error));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_receiver_database_and_exports_without_overwriting() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("teacher.db");
        let destination = dir.path().join("homework.bin");
        let receiver = Connection::open(&db).unwrap();
        receiver.execute_batch("CREATE TABLE inbox (sender TEXT, id TEXT, payload TEXT, PRIMARY KEY (sender, id));").unwrap();
        receiver.execute("INSERT INTO inbox VALUES (?1, ?2, ?3)", params![
            "student", "submission", r#"{"text":"Homework","attachment":{"name":"homework.bin","data":"AP8="}}"#,
        ]).unwrap();

        let rows = list(&db).unwrap();
        assert_eq!(rows[0], json!({"sender":"student", "id":"submission", "text":"Homework", "attachment":"homework.bin"}));
        assert!(save_attachment(&db, "wrong-peer", "submission", &destination).is_err());
        save_attachment(&db, "student", "submission", &destination).unwrap();
        assert!(save_attachment(&db, "student", "submission", &destination).is_err());
        assert_eq!(std::fs::read(destination).unwrap(), [0, 255]);
    }
}
