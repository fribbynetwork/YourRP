// SPDX-License-Identifier: GPL-3.0-or-later
//! Richieste a un server compatibile OpenAI (LocalAI, llama.cpp, Ollama, LM Studio…).
//! Il ragionamento del modello (campi `reasoning` / `reasoning_content`) non viene mai
//! passato all'interfaccia: si segnala solo che il modello «sta pensando».

use base64::Engine;
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Conn {
    pub base_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub insecure_tls: bool,
}

fn client(conn: &Conn, timeout: Option<Duration>) -> Result<reqwest::Client, String> {
    let mut b = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .danger_accept_invalid_certs(conn.insecure_tls);
    if let Some(t) = timeout {
        b = b.timeout(t);
    }
    b.build().map_err(|e| e.to_string())
}

fn url(conn: &Conn, path: &str) -> String {
    format!("{}/{}", conn.base_url.trim().trim_end_matches('/'), path)
}

/// Invia la richiesta; un 401 viene ritentato una volta (LocalAI a volte ne dà di transitori)
async fn send(conn: &Conn, timeout: Option<Duration>, path: &str, body: Option<&Value>) -> Result<reqwest::Response, String> {
    let c = client(conn, timeout)?;
    for attempt in 0..2 {
        let mut req = match body {
            Some(b) => c.post(url(conn, path)).json(b),
            None => c.get(url(conn, path)),
        };
        if !conn.api_key.trim().is_empty() {
            req = req.bearer_auth(conn.api_key.trim());
        }
        let resp = req.send().await.map_err(|e| format!("connection|{e}"))?;
        if resp.status().as_u16() == 401 && attempt == 0 {
            tokio::time::sleep(Duration::from_millis(1500)).await;
            continue;
        }
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            let short: String = text.chars().take(400).collect();
            return Err(format!("HTTP {}: {}", status.as_u16(), short.trim()));
        }
        return Ok(resp);
    }
    Err("HTTP 401".into())
}

pub async fn models(conn: Conn) -> Result<Vec<String>, String> {
    let resp = send(&conn, Some(Duration::from_secs(30)), "models", None).await?;
    let v: Value = resp.json().await.map_err(|e| e.to_string())?;
    let mut list: Vec<String> = v["data"]
        .as_array()
        .map(|a| a.iter().filter_map(|m| m["id"].as_str().map(String::from)).collect())
        .unwrap_or_default();
    list.sort_by_key(|s| s.to_lowercase());
    Ok(list)
}

/// Modelli che generano immagini. LocalAI li indica in /models/capabilities; se il server
/// non lo supporta si restituisce l'elenco completo (filtered = false).
pub async fn image_models(conn: Conn) -> Result<Value, String> {
    if let Ok(resp) = send(&conn, Some(Duration::from_secs(30)), "models/capabilities", None).await {
        if let Ok(v) = resp.json::<Value>().await {
            if let Some(list) = v["data"].as_array() {
                let has = |m: &Value, key: &str, what: &str| m[key].as_array().is_some_and(|a| a.iter().any(|x| x == what));
                let mut ids: Vec<String> = list
                    .iter()
                    .filter(|m| has(m, "capabilities", "image") && !has(m, "capabilities", "video") && !has(m, "output_modalities", "video"))
                    .filter_map(|m| m["id"].as_str().map(String::from))
                    // Upscaler e modelli video si dichiarano "image" ma non servono qui
                    .filter(|id| {
                        let l = id.to_lowercase();
                        !["upscal", "t2v", "i2v", "video"].iter().any(|w| l.contains(w))
                    })
                    .collect();
                ids.sort_by_key(|s| s.to_lowercase());
                return Ok(serde_json::json!({ "models": ids, "filtered": true }));
            }
        }
    }
    let all = models(conn).await?;
    Ok(serde_json::json!({ "models": all, "filtered": false }))
}

fn message_content(v: &Value) -> String {
    v["choices"][0]["message"]["content"].as_str().unwrap_or("").to_string()
}

pub async fn complete(conn: Conn, mut body: Value) -> Result<Value, String> {
    body["stream"] = json!(false);
    let resp = send(&conn, Some(Duration::from_secs(900)), "chat/completions", Some(&body)).await?;
    let v: Value = resp.json().await.map_err(|e| e.to_string())?;
    Ok(json!({
        "content": message_content(&v),
        "usage": v["usage"],
        "finish": v["choices"][0]["finish_reason"],
    }))
}

pub async fn stream(app: AppHandle, id: String, conn: Conn, mut body: Value, cancel: Arc<AtomicBool>) -> Result<Value, String> {
    body["stream"] = json!(true);
    body["stream_options"] = json!({ "include_usage": true });
    let resp = send(&conn, None, "chat/completions", Some(&body)).await?;

    // Server che ignorano lo streaming e rispondono con un JSON unico
    let is_json = resp
        .headers()
        .get("content-type")
        .and_then(|h| h.to_str().ok())
        .is_some_and(|c| c.contains("application/json"));
    if is_json {
        let v: Value = resp.json().await.map_err(|e| e.to_string())?;
        let content = message_content(&v);
        let _ = app.emit("llm-chunk", json!({ "id": id, "delta": content }));
        return Ok(json!({ "content": content, "usage": v["usage"], "finish": v["choices"][0]["finish_reason"] }));
    }

    let mut bytes = resp.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    let mut content = String::new();
    let mut usage = Value::Null;
    let mut finish = Value::Null;
    let mut thinking_sent = false;
    'outer: while let Some(chunk) = bytes.next().await {
        if cancel.load(Ordering::Relaxed) {
            finish = json!("cancelled");
            break;
        }
        let chunk = chunk.map_err(|e| format!("streaming: {e}"))?;
        buf.extend_from_slice(&chunk);
        while let Some(pos) = buf.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = buf.drain(..=pos).collect();
            let line = String::from_utf8_lossy(&line);
            let line = line.trim();
            let Some(data) = line.strip_prefix("data:") else { continue };
            let data = data.trim();
            if data == "[DONE]" {
                break 'outer;
            }
            let Ok(v) = serde_json::from_str::<Value>(data) else { continue };
            if let Some(err) = v.get("error") {
                return Err(err.to_string());
            }
            if v.get("usage").is_some_and(|u| !u.is_null()) {
                usage = v["usage"].clone();
            }
            let choice = &v["choices"][0];
            if let Some(d) = choice["delta"]["content"].as_str() {
                if !d.is_empty() {
                    content.push_str(d);
                    let _ = app.emit("llm-chunk", json!({ "id": id, "delta": d }));
                }
            }
            let reasoning = choice["delta"]["reasoning"].as_str().or(choice["delta"]["reasoning_content"].as_str());
            if !thinking_sent && reasoning.is_some_and(|r| !r.is_empty()) {
                thinking_sent = true;
                let _ = app.emit("llm-thinking", json!({ "id": id }));
            }
            if let Some(f) = choice["finish_reason"].as_str() {
                finish = json!(f);
            }
        }
    }
    Ok(json!({ "content": content, "usage": usage, "finish": finish }))
}

/// Vero se i due indirizzi hanno lo stesso protocollo, lo stesso nome e la stessa porta
fn same_server(a: &str, b: &str) -> bool {
    match (reqwest::Url::parse(a.trim()), reqwest::Url::parse(b.trim())) {
        (Ok(a), Ok(b)) => a.has_host() && a.origin() == b.origin(),
        _ => false,
    }
}

/// Genera un'immagine e restituisce il PNG in base64 puro
pub async fn image(conn: Conn, mut body: Value) -> Result<String, String> {
    body["response_format"] = json!("b64_json");
    body["n"] = json!(1);
    let resp = send(&conn, Some(Duration::from_secs(600)), "images/generations", Some(&body)).await?;
    let v: Value = resp.json().await.map_err(|e| e.to_string())?;
    if let Some(b64) = v["data"][0]["b64_json"].as_str() {
        return Ok(b64.to_string());
    }
    if let Some(u) = v["data"][0]["url"].as_str() {
        let c = client(&conn, Some(Duration::from_secs(120)))?;
        let mut req = c.get(u);
        // La chiave va solo al server impostato: il link può portare altrove
        if !conn.api_key.trim().is_empty() && same_server(&conn.base_url, u) {
            req = req.bearer_auth(conn.api_key.trim());
        }
        let bytes = req.send().await.map_err(|e| e.to_string())?.bytes().await.map_err(|e| e.to_string())?;
        return Ok(base64::engine::general_purpose::STANDARD.encode(bytes));
    }
    Err("no_image".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::Mutex;

    /// Server di prova: risponde sempre `body` e annota percorso e intestazione Authorization
    fn server(body: impl Fn(u16) -> String + Send + 'static) -> (u16, Arc<Mutex<Vec<(String, String)>>>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let mut s = s.unwrap();
                let mut r = BufReader::new(s.try_clone().unwrap());
                let (mut first, mut auth, mut len) = (String::new(), String::new(), 0usize);
                r.read_line(&mut first).unwrap();
                loop {
                    let mut h = String::new();
                    r.read_line(&mut h).unwrap();
                    let h = h.trim();
                    if h.is_empty() {
                        break;
                    }
                    let (k, v) = h.split_once(':').unwrap();
                    match k.to_lowercase().as_str() {
                        "authorization" => auth = v.trim().to_string(),
                        "content-length" => len = v.trim().parse().unwrap(),
                        _ => {}
                    }
                }
                std::io::Read::read_exact(&mut r, &mut vec![0u8; len]).unwrap();
                log.lock().unwrap().push((first.split(' ').nth(1).unwrap().to_string(), auth));
                let b = body(port);
                write!(s, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", b.len(), b).unwrap();
            }
        });
        (port, seen)
    }

    fn conn(port: u16) -> Conn {
        Conn { base_url: format!("http://127.0.0.1:{port}/v1"), api_key: "prova".into(), insecure_tls: false }
    }

    #[test]
    fn stesso_server() {
        assert!(same_server("https://ia.example/v1", "https://IA.example:443/img/1.png"));
        assert!(!same_server("https://ia.example/v1", "http://ia.example/img/1.png"));
        assert!(!same_server("http://ia.example:8080/v1", "http://ia.example:9090/1.png"));
        assert!(!same_server("https://ia.example/v1", "https://ia.example.altro.test/1.png"));
        assert!(!same_server("https://ia.example/v1", "https://ia.example@altro.test/1.png"));
        assert!(!same_server("https://ia.example/v1", "/img/1.png"));
    }

    #[test]
    fn la_chiave_non_va_ad_altri_server() {
        let (altro, visti_altro) = server(|_| "PNG".into());
        let (ia, visti_ia) = server(move |_| format!(r#"{{"data":[{{"url":"http://127.0.0.1:{altro}/1.png"}}]}}"#));
        let r = tauri::async_runtime::block_on(image(conn(ia), json!({}))).unwrap();
        assert_eq!(r, "UE5H");
        assert_eq!(visti_ia.lock().unwrap()[0].1, "Bearer prova");
        assert_eq!(*visti_altro.lock().unwrap(), [("/1.png".to_string(), String::new())]);
    }

    #[test]
    fn la_chiave_va_allo_stesso_server() {
        let (ia, visti) = server(|p| format!(r#"{{"data":[{{"url":"http://127.0.0.1:{p}/1.png"}}]}}"#));
        tauri::async_runtime::block_on(image(conn(ia), json!({}))).unwrap();
        assert_eq!(visti.lock().unwrap()[1], ("/1.png".to_string(), "Bearer prova".to_string()));
    }
}
