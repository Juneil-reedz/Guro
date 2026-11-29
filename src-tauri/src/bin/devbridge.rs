//! Serves the same commands over HTTP so the screens can run in a browser during development
//! and in the end-to-end test: POST /api {"cmd": "...", "args": {...}}.
use guro_lib::store::{dispatch, Store};
use serde_json::{json, Value};

fn main() {
    let dir = std::env::args().nth(1).unwrap_or_else(|| ".devdata".into());
    let mut store = Store::open(std::path::Path::new(&dir)).expect("open data folder");
    let port = std::env::var("PORT").unwrap_or_else(|_| "8788".into());
    let server = tiny_http::Server::http(format!("127.0.0.1:{port}")).expect("start server");
    eprintln!("Guro dev bridge on http://127.0.0.1:{port} (data in {dir})");
    for mut req in server.incoming_requests() {
        let mut body = String::new();
        let _ = std::io::Read::read_to_string(req.as_reader(), &mut body);
        let v: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
        let out = match dispatch(&mut store, v["cmd"].as_str().unwrap_or(""), &v["args"]) {
            Ok(r) => json!({ "ok": r }),
            Err(e) => json!({ "err": e }),
        };
        let h = tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..]).unwrap();
        let _ = req.respond(tiny_http::Response::from_string(out.to_string()).with_header(h));
    }
}
