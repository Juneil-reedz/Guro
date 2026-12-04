//! The teacher's own data, kept on this computer in one SQLite file.
//!
//! Records are JSON documents grouped in collections (classes, students, scores, …). The screens own the
//! logic; this side stores, finds and backs up. Documents that also live in the cloud carry a `dirty` mark
//! until they are synced.

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};

pub type Res<T> = Result<T, String>;

pub fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub struct Store {
    pub conn: Connection,
    pub dir: PathBuf,
}

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS docs (
  coll TEXT NOT NULL,
  id TEXT NOT NULL,
  class_id TEXT,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  dirty INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (coll, id)
);
CREATE INDEX IF NOT EXISTS docs_class ON docs (coll, class_id);
CREATE INDEX IF NOT EXISTS docs_dirty ON docs (dirty) WHERE dirty = 1;
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"#;

impl Store {
    pub fn open(dir: &Path) -> Res<Self> {
        for d in ["", "files", "backups", "exports"] {
            std::fs::create_dir_all(dir.join(d)).map_err(err)?;
        }
        let conn = Connection::open(dir.join("guro.db")).map_err(err)?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 4000;").map_err(err)?;
        conn.execute_batch(SCHEMA).map_err(err)?;
        let s = Store { conn, dir: dir.to_path_buf() };
        let _ = s.daily_backup();
        Ok(s)
    }

    #[cfg(test)]
    pub fn memory(dir: &Path) -> Self {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        Store { conn, dir: dir.to_path_buf() }
    }

    fn row(data: String, id: String, dirty: i64, deleted: i64, updated: String) -> Value {
        let mut v: Value = serde_json::from_str(&data).unwrap_or_else(|_| json!({}));
        if let Some(m) = v.as_object_mut() {
            m.insert("id".into(), json!(id));
            m.insert("_dirty".into(), json!(dirty == 1));
            m.insert("_updated".into(), json!(updated));
            if deleted == 1 {
                m.insert("_deleted".into(), json!(true));
            }
        }
        v
    }

    /// Every document of every collection (deleted ones left out), grouped by collection.
    pub fn load_all(&self) -> Res<Value> {
        let mut st = self.conn.prepare("SELECT coll, id, data, dirty, deleted, updated_at FROM docs WHERE deleted = 0 ORDER BY coll, rowid").map_err(err)?;
        let mut out = Map::new();
        let rows = st
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))
            .map_err(err)?;
        for r in rows {
            let (coll, id, data, dirty, deleted, up) = r.map_err(err)?;
            out.entry(coll).or_insert_with(|| json!([])).as_array_mut().unwrap().push(Self::row(data, id, dirty, deleted, up));
        }
        let kv: Map<String, Value> = self
            .conn
            .prepare("SELECT key, value FROM kv")
            .map_err(err)?
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(err)?
            .filter_map(|r| r.ok())
            .map(|(k, v)| (k, serde_json::from_str(&v).unwrap_or(Value::String(v))))
            .collect();
        Ok(json!({ "docs": out, "kv": kv }))
    }

    pub fn put(&self, coll: &str, id: &str, doc: &Value, dirty: bool) -> Res<Value> {
        if coll.is_empty() || id.is_empty() {
            return Err("A record needs a collection and an id.".into());
        }
        let mut d = doc.clone();
        if let Some(m) = d.as_object_mut() {
            m.retain(|k, _| !k.starts_with('_'));
            m.remove("id");
        }
        let class_id = doc.get("classId").and_then(|v| v.as_str()).map(str::to_string);
        self.conn
            .execute(
                "INSERT INTO docs (coll, id, class_id, data, dirty, deleted) VALUES (?1, ?2, ?3, ?4, ?5, 0)
                 ON CONFLICT (coll, id) DO UPDATE SET class_id = excluded.class_id, data = excluded.data,
                   dirty = MAX(docs.dirty, excluded.dirty), deleted = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')",
                params![coll, id, class_id, d.to_string(), dirty as i64],
            )
            .map_err(err)?;
        Ok(json!({ "id": id }))
    }

    pub fn put_many(&mut self, items: &[Value]) -> Res<usize> {
        let tx = self.conn.transaction().map_err(err)?;
        let mut n = 0;
        for it in items {
            let coll = it["coll"].as_str().unwrap_or("");
            let id = it["id"].as_str().unwrap_or("");
            let mut d = it["doc"].clone();
            if let Some(m) = d.as_object_mut() {
                m.retain(|k, _| !k.starts_with('_'));
                m.remove("id");
            }
            let class_id = it["doc"].get("classId").and_then(|v| v.as_str()).map(str::to_string);
            tx.execute(
                "INSERT INTO docs (coll, id, class_id, data, dirty, deleted) VALUES (?1, ?2, ?3, ?4, ?5, 0)
                 ON CONFLICT (coll, id) DO UPDATE SET class_id = excluded.class_id, data = excluded.data,
                   dirty = MAX(docs.dirty, excluded.dirty), deleted = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')",
                params![coll, id, class_id, d.to_string(), it["dirty"].as_bool().unwrap_or(false) as i64],
            )
            .map_err(err)?;
            n += 1;
        }
        tx.commit().map_err(err)?;
        Ok(n)
    }

    /// Removes a document. Synced collections keep a marker so the removal reaches the cloud.
    pub fn delete(&self, coll: &str, id: &str, keep_marker: bool) -> Res<()> {
        if keep_marker {
            self.conn.execute("UPDATE docs SET deleted = 1, dirty = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE coll = ?1 AND id = ?2", [coll, id]).map_err(err)?;
        } else {
            self.conn.execute("DELETE FROM docs WHERE coll = ?1 AND id = ?2", [coll, id]).map_err(err)?;
        }
        Ok(())
    }

    /// Remove the archived class and its records together, including pending sync documents.
    pub fn delete_archived_class(&mut self, id: &str) -> Res<()> {
        let tx = self.conn.transaction().map_err(err)?;
        let data: Option<String> = tx.query_row(
            "SELECT data FROM docs WHERE coll = 'classes' AND id = ?1 AND deleted = 0",
            [id],
            |row| row.get(0),
        ).optional().map_err(err)?;
        let Some(data) = data else { return Ok(()); };
        let class: Value = serde_json::from_str(&data).map_err(err)?;
        if class["archived"].as_bool() != Some(true) {
            return Err("Archive the class before permanently deleting it.".into());
        }
        tx.execute(
            "DELETE FROM docs WHERE (coll = 'classes' AND id = ?1) OR (coll <> 'classes' AND class_id = ?1)",
            [id],
        ).map_err(err)?;
        tx.commit().map_err(err)
    }

    /// Documents waiting to be sent to the cloud, including removals.
    pub fn dirty(&self) -> Res<Value> {
        let mut st = self.conn.prepare("SELECT coll, id, data, dirty, deleted, updated_at FROM docs WHERE dirty = 1 ORDER BY rowid").map_err(err)?;
        let rows: Vec<Value> = st
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))
            .map_err(err)?
            .filter_map(|r| r.ok())
            .map(|(coll, id, data, dirty, deleted, up)| json!({ "coll": coll, "doc": Self::row(data, id, dirty, deleted, up) }))
            .collect();
        Ok(json!(rows))
    }

    /// Marks documents as synced, unless they changed again since `before` (the time the sync read them).
    pub fn clean(&mut self, items: &[Value]) -> Res<usize> {
        let tx = self.conn.transaction().map_err(err)?;
        let mut n = 0;
        for it in items {
            let (coll, id, at) = (it["coll"].as_str().unwrap_or(""), it["id"].as_str().unwrap_or(""), it["updated"].as_str().unwrap_or(""));
            n += tx.execute("UPDATE docs SET dirty = 0 WHERE coll = ?1 AND id = ?2 AND updated_at <= ?3", params![coll, id, at]).map_err(err)?;
            tx.execute("DELETE FROM docs WHERE coll = ?1 AND id = ?2 AND deleted = 1 AND dirty = 0", params![coll, id]).map_err(err)?;
        }
        tx.commit().map_err(err)?;
        Ok(n)
    }

    pub fn kv_set(&self, key: &str, value: &Value) -> Res<()> {
        self.conn
            .execute("INSERT INTO kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value", params![key, value.to_string()])
            .map_err(err)?;
        Ok(())
    }

    pub fn kv_get(&self, key: &str) -> Res<Value> {
        let v: Option<String> = self.conn.query_row("SELECT value FROM kv WHERE key = ?1", [key], |r| r.get(0)).optional().map_err(err)?;
        Ok(v.map(|s| serde_json::from_str(&s).unwrap_or(Value::String(s))).unwrap_or(Value::Null))
    }

    // ---------- files ----------

    /// Copies a file into Guro's own folder so it stays with the class even if the original moves.
    pub fn import_file(&self, class_id: &str, src: &str) -> Res<Value> {
        let src = PathBuf::from(src);
        let meta = std::fs::metadata(&src).map_err(|_| "That file can't be opened.".to_string())?;
        let name = src.file_name().map(|n| n.to_string_lossy().to_string()).ok_or("That file has no name.")?;
        let safe_class: String = class_id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
        let folder = self.dir.join("files").join(&safe_class);
        std::fs::create_dir_all(&folder).map_err(err)?;
        let mut dest = folder.join(&name);
        let mut i = 2;
        while dest.exists() {
            let stem = src.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
            let ext = src.extension().map(|s| format!(".{}", s.to_string_lossy())).unwrap_or_default();
            dest = folder.join(format!("{stem} ({i}){ext}"));
            i += 1;
        }
        std::fs::copy(&src, &dest).map_err(err)?;
        Ok(json!({ "name": dest.file_name().map(|n| n.to_string_lossy().to_string()), "path": dest.to_string_lossy(), "size": meta.len() }))
    }

    /// Saves bytes (a downloaded submission, an export) and returns where they went.
    pub fn save_bytes(&self, folder: &str, name: &str, b64: &str) -> Res<Value> {
        use base64::Engine;
        let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|_| "The file data was damaged.".to_string())?;
        let safe: String = name.chars().map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c }).collect();
        let sub: String = folder.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '/').collect();
        let dir = self.dir.join(if sub.is_empty() { "exports".into() } else { sub });
        std::fs::create_dir_all(&dir).map_err(err)?;
        let path = dir.join(&safe);
        std::fs::write(&path, bytes).map_err(err)?;
        Ok(json!({ "path": path.to_string_lossy() }))
    }

    pub fn read_file_b64(&self, path: &str) -> Res<String> {
        use base64::Engine;
        let p = PathBuf::from(path);
        let meta = std::fs::metadata(&p).map_err(|_| "That file is missing. It may have been moved or deleted.".to_string())?;
        if meta.len() > 25 * 1024 * 1024 {
            return Err("That file is larger than 25 MB.".into());
        }
        Ok(base64::engine::general_purpose::STANDARD.encode(std::fs::read(p).map_err(err)?))
    }

    pub fn write_export(&self, name: &str, text: &str) -> Res<Value> {
        let safe: String = name.chars().map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c }).collect();
        let path = self.dir.join("exports").join(safe);
        std::fs::write(&path, format!("\u{feff}{text}")).map_err(err)?;
        Ok(json!({ "path": path.to_string_lossy() }))
    }

    // ---------- backups ----------

    fn copy_to(&self, file: &Path) -> Res<()> {
        let mut dst = Connection::open(file).map_err(err)?;
        let b = rusqlite::backup::Backup::new(&self.conn, &mut dst).map_err(err)?;
        b.run_to_completion(256, std::time::Duration::from_millis(0), None).map_err(err)
    }

    pub fn daily_backup(&self) -> Res<()> {
        let dir = self.dir.join("backups");
        let file = dir.join(format!("guro-{}.db", chrono::Local::now().format("%Y-%m-%d")));
        if !file.exists() {
            self.copy_to(&file)?;
        }
        let mut all: Vec<_> = std::fs::read_dir(&dir).map_err(err)?.flatten().map(|e| e.path()).filter(|p| p.extension().map(|x| x == "db").unwrap_or(false)).collect();
        all.sort();
        while all.len() > 30 {
            let _ = std::fs::remove_file(all.remove(0));
        }
        Ok(())
    }

    pub fn backup_now(&self) -> Res<String> {
        let name = format!("guro-{}.db", chrono::Local::now().format("%Y-%m-%d-%H%M%S"));
        self.copy_to(&self.dir.join("backups").join(&name))?;
        Ok(name)
    }

    pub fn backups(&self) -> Res<Value> {
        let mut out = vec![];
        for e in std::fs::read_dir(self.dir.join("backups")).map_err(err)?.flatten() {
            let p = e.path();
            if p.extension().map(|x| x == "db").unwrap_or(false) {
                out.push(json!({ "name": p.file_name().map(|n| n.to_string_lossy().to_string()), "size": e.metadata().map(|m| m.len()).unwrap_or(0) }));
            }
        }
        out.sort_by(|a, b| b["name"].as_str().cmp(&a["name"].as_str()));
        Ok(json!(out))
    }

    pub fn restore(&mut self, name: &str) -> Res<Value> {
        if name.contains(['/', '\\']) || !name.ends_with(".db") {
            return Err("Choose a backup from the list.".into());
        }
        let file = self.dir.join("backups").join(name);
        if !file.exists() {
            return Err("That backup no longer exists.".into());
        }
        let before = self.backup_now()?;
        self.conn.restore(rusqlite::MAIN_DB, &file, None::<fn(rusqlite::backup::Progress)>).map_err(err)?;
        self.conn.execute_batch(SCHEMA).map_err(err)?;
        Ok(json!({ "restored": name, "savedAs": before }))
    }
}

/// Routes a command from the screens.
pub fn dispatch(s: &mut Store, cmd: &str, a: &Value) -> Res<Value> {
    let t = |k: &str| a.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    match cmd {
        "load" => s.load_all(),
        "put" => s.put(&t("coll"), &t("id"), &a["doc"], a["dirty"].as_bool().unwrap_or(false)),
        "put_many" => s.put_many(a["items"].as_array().map(|v| v.as_slice()).unwrap_or(&[])).map(Value::from),
        "delete" => s.delete(&t("coll"), &t("id"), a["sync"].as_bool().unwrap_or(false)).map(|_| Value::Null),
        "delete_archived_class" => s.delete_archived_class(&t("id")).map(|_| Value::Null),
        "dirty" => s.dirty(),
        "clean" => s.clean(a["items"].as_array().map(|v| v.as_slice()).unwrap_or(&[])).map(Value::from),
        "kv_set" => s.kv_set(&t("key"), &a["value"]).map(|_| Value::Null),
        "kv_get" => s.kv_get(&t("key")),
        "import_file" => s.import_file(&t("classId"), &t("path")),
        "save_bytes" => s.save_bytes(&t("folder"), &t("name"), &t("b64")),
        "read_file" => s.read_file_b64(&t("path")).map(Value::from),
        "write_export" => s.write_export(&t("name"), &t("text")),
        "backup_now" => s.backup_now().map(Value::from),
        "backups" => s.backups(),
        "restore" => s.restore(&t("name")),
        "folder" => Ok(json!(s.dir.join(match t("which").as_str() { "backups" => "backups", "exports" => "exports", "files" => "files", _ => "" }).to_string_lossy())),
        "info" => Ok(json!({ "version": env!("CARGO_PKG_VERSION"), "dataFolder": s.dir.to_string_lossy() })),
        _ => Err(format!("Unknown command: {cmd}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permanent_class_deletion_requires_archive_and_keeps_other_classes() {
        let tmp = tempfile::tempdir().unwrap();
        let mut s = Store::memory(tmp.path());
        s.put("classes", "one", &json!({ "archived": false }), false).unwrap();
        s.put("classes", "two", &json!({ "archived": true }), false).unwrap();
        s.put("students", "s1", &json!({ "classId": "one" }), true).unwrap();
        s.put("students", "s2", &json!({ "classId": "two" }), true).unwrap();
        s.put("attendance", "one", &json!({ "classId": "one" }), false).unwrap();
        assert!(s.delete_archived_class("one").is_err());
        assert_eq!(s.load_all().unwrap()["docs"]["students"].as_array().unwrap().len(), 2);

        s.put("classes", "one", &json!({ "archived": true }), true).unwrap();
        s.delete_archived_class("one").unwrap();
        s.delete_archived_class("one").unwrap();
        let remaining = s.load_all().unwrap();
        assert_eq!(remaining["docs"]["classes"][0]["id"], "two");
        assert_eq!(remaining["docs"]["students"][0]["id"], "s2");
        assert!(remaining["docs"]["attendance"].is_null());
        assert_eq!(s.dirty().unwrap().as_array().unwrap().len(), 1);
    }

    #[test]
    fn put_load_dirty_clean_delete() {
        let tmp = tempfile::tempdir().unwrap();
        let mut s = Store::memory(tmp.path());
        s.put("classes", "c1", &json!({ "code": "IT 213", "_dirty": true }), true).unwrap();
        s.put("students", "s1", &json!({ "classId": "c1", "first": "Bea" }), true).unwrap();
        let all = s.load_all().unwrap();
        assert_eq!(all["docs"]["classes"][0]["code"], "IT 213");
        assert_eq!(all["docs"]["students"][0]["classId"], "c1");
        let d = s.dirty().unwrap();
        assert_eq!(d.as_array().unwrap().len(), 2);
        let up = d[0]["doc"]["_updated"].as_str().unwrap().to_string();
        s.clean(&[json!({ "coll": "classes", "id": "c1", "updated": up })]).unwrap();
        assert_eq!(s.dirty().unwrap().as_array().unwrap().len(), 1);
        // A removal of a synced record waits for the sync, then disappears.
        s.delete("students", "s1", true).unwrap();
        assert!(s.load_all().unwrap()["docs"].get("students").is_none());
        let d = s.dirty().unwrap();
        assert_eq!(d[0]["doc"]["_deleted"], true);
        let up = d[0]["doc"]["_updated"].as_str().unwrap().to_string();
        s.clean(&[json!({ "coll": "students", "id": "s1", "updated": up })]).unwrap();
        assert_eq!(s.dirty().unwrap().as_array().unwrap().len(), 0);
        s.kv_set("session", &json!({ "a": 1 })).unwrap();
        assert_eq!(s.kv_get("session").unwrap()["a"], 1);
    }
}
