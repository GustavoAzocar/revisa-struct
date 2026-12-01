use crate::{atomic_save, request_bytes};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{ipc::Request, AppHandle, Manager};

static DRAFTS: Mutex<()> = Mutex::new(());

fn valid_key(key: &str) -> bool {
    key.split_once('-').is_some_and(|(kind, hash)| {
        matches!(kind, "pdf" | "revisa")
            && hash.len() == 64
            && hash
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
    })
}

fn path(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
    if !valid_key(key) {
        return Err("Identificador de rascunho inválido.".into());
    }
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    Ok(root.join("drafts").join(format!("{key}.json")))
}

fn error_message(error: io::Error) -> String {
    if error.kind() == io::ErrorKind::StorageFull {
        return format!("QuotaExceededError: {error}");
    }
    error.to_string()
}

fn read(path: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(data) => Ok(Some(data)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error_message(error)),
    }
}

fn parse(data: &str) -> Result<Value, String> {
    serde_json::from_str(data).map_err(|_| "Rascunho local inválido.".into())
}

fn remove(path: &Path, stamp: &str) -> Result<(), String> {
    if let Some(data) = read(path)? {
        if parse(&data)?.get("stamp").and_then(Value::as_str) == Some(stamp) {
            fs::remove_file(path).map_err(error_message)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn draft_fingerprint(request: Request<'_>) -> Result<String, String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(request_bytes(&request)?.as_ref())
    ))
}

#[tauri::command]
pub async fn draft_read(app: AppHandle, key: String) -> Result<Option<String>, String> {
    read(&path(&app, &key)?)
}

#[tauri::command]
pub async fn draft_put(app: AppHandle, key: String, data: String) -> Result<(), String> {
    let path = path(&app, &key)?;
    let record = parse(&data)?;
    if record.get("stamp").and_then(Value::as_str).is_none()
        || record.get("version").and_then(Value::as_u64) != Some(1)
        || !record.get("review").is_some_and(Value::is_object)
    {
        return Err("Rascunho local inválido.".into());
    }
    let _guard = DRAFTS.lock().map_err(|error| error.to_string())?;
    fs::create_dir_all(path.parent().ok_or("Pasta de rascunhos inválida.")?)
        .map_err(error_message)?;
    atomic_save::replace_private(&path, data.as_bytes()).map_err(error_message)
}

#[tauri::command]
pub async fn draft_remove(app: AppHandle, key: String, stamp: String) -> Result<(), String> {
    let path = path(&app, &key)?;
    let _guard = DRAFTS.lock().map_err(|error| error.to_string())?;
    remove(&path, &stamp)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_a_document_hash_and_never_a_path() {
        assert!(valid_key(&format!("pdf-{}", "a".repeat(64))));
        for key in ["../arquivo", "pdf-abc", "revisa-../../arquivo", "pdf-"] {
            assert!(!valid_key(key));
        }
    }

    #[test]
    fn removes_only_the_expected_checkpoint() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("draft.json");
        atomic_save::replace_private(&path, br#"{"stamp":"new"}"#).unwrap();
        remove(&path, "old").unwrap();
        assert!(path.exists());
        remove(&path, "new").unwrap();
        assert!(!path.exists());
    }
}
