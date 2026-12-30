// SPDX-License-Identifier: GPL-3.0-or-later
// In release niente finestra della console accanto all'app
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod aggiorna;
mod finestra;
mod llm;
mod vault;

use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use vault::{Opened, Vault};

const PROGRAMMA: aggiorna::Programma = aggiorna::Programma {
    nome: "yourrp",
    agente: "YourRP",
    variabile: "YOURRP_CHECKLAST",
    repo: "fribbynetwork/YourRP",
};

struct AppState {
    path: PathBuf,
    vault: Arc<Mutex<Option<Vault>>>,
    cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

/// Il file dei dati. Per le prove se ne può indicare un altro con la variabile YOURRP_DATA.
fn data_path() -> PathBuf {
    if let Ok(p) = std::env::var("YOURRP_DATA") {
        return PathBuf::from(p);
    }
    cartella_dati().join("yourrp.dat")
}

/// Esegue il lavoro pesante (Argon2, scrittura del file) fuori dal thread dell'interfaccia
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------- archivio

#[tauri::command]
fn vault_exists(state: State<AppState>) -> bool {
    state.path.exists()
}

#[tauri::command]
async fn vault_create(state: State<'_, AppState>, password: String, duress_pin: Option<String>, json: String) -> Result<(), String> {
    let (path, slot) = (state.path.clone(), state.vault.clone());
    blocking(move || {
        if path.exists() {
            return Err("exists".into());
        }
        let v = Vault::create(&password, duress_pin.as_deref()).map_err(|e| e.code())?;
        v.save(&path, &json).map_err(|e| e.code())?;
        *slot.lock().unwrap() = Some(v);
        Ok(())
    })
    .await
}

/// Restituisce il JSON dei dati. Con il PIN di emergenza restituisce "{}" come un archivio nuovo.
#[tauri::command]
async fn vault_unlock(state: State<'_, AppState>, password: String) -> Result<String, String> {
    let (path, slot) = (state.path.clone(), state.vault.clone());
    blocking(move || match Vault::open_file(&path, &password).map_err(|e| e.code())? {
        Opened::Normal(v, json) => {
            *slot.lock().unwrap() = Some(v);
            Ok(json)
        }
        Opened::Duress(v) => {
            *slot.lock().unwrap() = Some(v);
            Ok("{}".into())
        }
    })
    .await
}

#[tauri::command]
async fn vault_save(state: State<'_, AppState>, json: String) -> Result<(), String> {
    let (path, slot) = (state.path.clone(), state.vault.clone());
    blocking(move || {
        let guard = slot.lock().unwrap();
        let v = guard.as_ref().ok_or("locked")?;
        v.save(&path, &json).map_err(|e| e.code())
    })
    .await
}

#[tauri::command]
fn vault_lock(state: State<AppState>) {
    // La chiave viene azzerata in memoria (Zeroizing) quando il Vault viene distrutto
    *state.vault.lock().unwrap() = None;
}

/// Tasto antipanico: chiude subito il programma (la chiave in memoria viene azzerata)
#[tauri::command]
fn app_exit(app: AppHandle, state: State<AppState>) {
    *state.vault.lock().unwrap() = None;
    app.exit(0);
}

#[tauri::command]
async fn vault_check_password(state: State<'_, AppState>, password: String) -> Result<bool, String> {
    let slot = state.vault.clone();
    blocking(move || Ok(slot.lock().unwrap().as_ref().ok_or("locked")?.check_password(&password))).await
}

#[tauri::command]
async fn vault_change_password(state: State<'_, AppState>, password: String, duress_pin: Option<String>, json: String) -> Result<(), String> {
    let (path, slot) = (state.path.clone(), state.vault.clone());
    blocking(move || {
        let mut guard = slot.lock().unwrap();
        let v = guard.as_mut().ok_or("locked")?;
        v.change_password(&password, duress_pin.as_deref()).map_err(|e| e.code())?;
        v.save(&path, &json).map_err(|e| e.code())
    })
    .await
}

#[tauri::command]
async fn vault_set_duress(state: State<'_, AppState>, duress_pin: Option<String>, json: String) -> Result<(), String> {
    let (path, slot) = (state.path.clone(), state.vault.clone());
    blocking(move || {
        let mut guard = slot.lock().unwrap();
        let v = guard.as_mut().ok_or("locked")?;
        v.set_duress(duress_pin.as_deref()).map_err(|e| e.code())?;
        v.save(&path, &json).map_err(|e| e.code())
    })
    .await
}

#[tauri::command]
fn vault_info(state: State<AppState>) -> Value {
    let size = std::fs::metadata(&state.path).map(|m| m.len()).unwrap_or(0);
    serde_json::json!({ "path": state.path.to_string_lossy(), "size": size })
}

/// Copia il file cifrato dove sceglie l'utente (resta cifrato con la stessa password)
#[tauri::command]
async fn vault_backup(app: AppHandle, state: State<'_, AppState>, file_name: String) -> Result<Option<String>, String> {
    let path = state.path.clone();
    blocking(move || {
        let Some(dest) = app.dialog().file().set_file_name(&file_name).add_filter("YourRP", &["dat"]).blocking_save_file() else {
            return Ok(None);
        };
        let dest = dest.into_path().map_err(|e| e.to_string())?;
        // Si legge e si riscrive: copiare anche i permessi può non riuscire sui file scelti da un Flatpak
        let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
        std::fs::write(&dest, bytes).map_err(|e| e.to_string())?;
        Ok(Some(dest.to_string_lossy().into_owned()))
    })
    .await
}

// ---------------------------------------------------------------- file

#[tauri::command]
async fn save_text_file(app: AppHandle, file_name: String, content: String, ext: String) -> Result<Option<String>, String> {
    blocking(move || {
        let Some(dest) = app.dialog().file().set_file_name(&file_name).add_filter(&ext, &[ext.as_str()]).blocking_save_file() else {
            return Ok(None);
        };
        let dest = dest.into_path().map_err(|e| e.to_string())?;
        std::fs::write(&dest, content).map_err(|e| e.to_string())?;
        Ok(Some(dest.to_string_lossy().into_owned()))
    })
    .await
}

/// Salva su file un'immagine ricevuta in base64 (solo quando l'utente lo chiede)
#[tauri::command]
async fn save_image_file(app: AppHandle, file_name: String, base64: String, ext: String) -> Result<Option<String>, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64.trim()).map_err(|e| e.to_string())?;
    blocking(move || {
        let Some(dest) = app.dialog().file().set_file_name(&file_name).add_filter(&ext, &[ext.as_str()]).blocking_save_file() else {
            return Ok(None);
        };
        let dest = dest.into_path().map_err(|e| e.to_string())?;
        std::fs::write(&dest, bytes).map_err(|e| e.to_string())?;
        Ok(Some(dest.to_string_lossy().into_owned()))
    })
    .await
}

#[tauri::command]
async fn open_text_file(app: AppHandle, ext: String) -> Result<Option<String>, String> {
    blocking(move || {
        let Some(src) = app.dialog().file().add_filter(&ext, &[ext.as_str()]).blocking_pick_file() else {
            return Ok(None);
        };
        let src = src.into_path().map_err(|e| e.to_string())?;
        std::fs::read_to_string(&src).map(Some).map_err(|e| e.to_string())
    })
    .await
}

// ---------------------------------------------------------------- LLM

#[tauri::command]
async fn llm_models(conn: llm::Conn) -> Result<Vec<String>, String> {
    llm::models(conn).await
}

#[tauri::command]
async fn image_models(conn: llm::Conn) -> Result<Value, String> {
    llm::image_models(conn).await
}

#[tauri::command]
async fn llm_complete(conn: llm::Conn, body: Value) -> Result<Value, String> {
    llm::complete(conn, body).await
}

#[tauri::command]
async fn llm_stream(app: AppHandle, state: State<'_, AppState>, id: String, conn: llm::Conn, body: Value) -> Result<Value, String> {
    let cancel = Arc::new(AtomicBool::new(false));
    state.cancels.lock().unwrap().insert(id.clone(), cancel.clone());
    let result = llm::stream(app, id.clone(), conn, body, cancel).await;
    state.cancels.lock().unwrap().remove(&id);
    result
}

#[tauri::command]
fn llm_cancel(state: State<AppState>, id: String) {
    if let Some(c) = state.cancels.lock().unwrap().get(&id) {
        c.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
async fn image_generate(conn: llm::Conn, body: Value) -> Result<String, String> {
    llm::image(conn, body).await
}

// ---------------------------------------------------------------- aggiornamenti e informazioni

/// Versione e sistema («windows», «linux», «macos»)
#[tauri::command]
fn app_info(app: AppHandle) -> Value {
    serde_json::json!({ "version": app.package_info().version.to_string(), "os": std::env::consts::OS })
}

/// L'ultima versione su daticloud.it e se è più nuova di questa
#[tauri::command(async)]
fn update_check(app: AppHandle) -> Result<Value, String> {
    let current = app.package_info().version.to_string();
    let latest = aggiorna::ultima_versione(&PROGRAMMA, &current)?;
    Ok(serde_json::json!({
        "current": current,
        "newer": aggiorna::piu_nuova(&latest, &current),
        "latest": latest,
        "flatpak": in_flatpak(),
    }))
}

/// Apre uno degli indirizzi del programma (pagina su daticloud.it, licenza, codice, fribbynetwork.net)
#[tauri::command]
fn open_site(key: String, lang: String) -> Result<(), String> {
    let url = aggiorna::sito(&PROGRAMMA, &key, &lang).ok_or_else(|| "site".to_string())?;
    aggiorna::apri_pagina(&url)
}

// ---------------------------------------------------------------- dove stanno i dati

/// La cartella del programma: per un AppImage quella del file .AppImage (l'eseguibile vero sta in un disco
/// temporaneo), su macOS quella che contiene il pacchetto .app
fn cartella_eseguibile() -> PathBuf {
    if let Some(d) = std::env::var_os("APPIMAGE").map(PathBuf::from).as_deref().and_then(|p| p.parent()) {
        return d.to_path_buf();
    }
    let exe = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("."));
    for avo in exe.ancestors() {
        if avo.extension().map(|e| e == "app").unwrap_or(false) {
            if let Some(d) = avo.parent() {
                return d.to_path_buf();
            }
        }
    }
    exe.parent().map(|d| d.to_path_buf()).unwrap_or_else(|| PathBuf::from("."))
}

/// Su Windows il programma è sempre portatile: i dati (yourrp.dat) e i file del motore WebView2 (EBWebView)
/// stanno accanto all'eseguibile e non resta niente in giro per il computer. Su Linux e macOS lo è se accanto
/// al programma c'è un file vuoto chiamato «portable»; altrimenti i dati vanno nelle cartelle standard.
fn modo_portatile() -> bool {
    cfg!(windows) || cartella_eseguibile().join("portable").exists()
}

/// Vero dentro un pacchetto Flatpak (il file c'è solo lì): gli aggiornamenti si installano in un altro modo
fn in_flatpak() -> bool {
    cfg!(target_os = "linux") && std::path::Path::new("/.flatpak-info").exists()
}

fn cartella_dati() -> PathBuf {
    if modo_portatile() {
        return cartella_eseguibile();
    }
    let casa = std::env::var("HOME").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from("."));
    if cfg!(target_os = "macos") {
        casa.join("Library").join("Application Support").join("YourRP")
    } else {
        std::env::var("XDG_DATA_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|_| casa.join(".local").join("share"))
            .join("yourrp")
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // La finestra si crea qui e non nella configurazione per poter scegliere la cartella del motore
            #[allow(unused_mut)]
            let mut nuova = tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::default())
                .title("YourRP")
                .inner_size(1440.0, 900.0)
                .min_inner_size(960.0, 620.0)
                .center()
                .focused(true)
                .incognito(true)
                .content_protected(true);
            #[cfg(any(windows, target_os = "linux"))]
            if modo_portatile() {
                nuova = nuova.data_directory(cartella_dati().join(if cfg!(windows) { "" } else { "webview" }));
            }
            // Misure e posizione stanno accanto al file dei dati
            let cartella = data_path().parent().map(PathBuf::from).unwrap_or_else(cartella_dati);
            // Su Linux e macOS la prima volta la cartella dei dati non c'è ancora
            let _ = std::fs::create_dir_all(&cartella);
            finestra::apri(nuova, cartella)?;
            Ok(())
        })
        .manage(AppState {
            path: data_path(),
            vault: Arc::new(Mutex::new(None)),
            cancels: Mutex::new(HashMap::new()),
        })
        .invoke_handler(tauri::generate_handler![
            vault_exists,
            vault_create,
            vault_unlock,
            vault_save,
            vault_lock,
            app_exit,
            vault_check_password,
            vault_change_password,
            vault_set_duress,
            vault_info,
            vault_backup,
            save_text_file,
            save_image_file,
            open_text_file,
            llm_models,
            image_models,
            llm_complete,
            llm_stream,
            llm_cancel,
            image_generate,
            app_info,
            update_check,
            open_site,
        ])
        .run(tauri::generate_context!())
        .expect("errore all'avvio di YourRP");
}
