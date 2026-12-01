#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod atomic_save;
mod drafts;

use std::{borrow::Cow, path::Path};
use tauri::ipc::{InvokeBody, Request};
use tauri_plugin_fs::FsExt;

fn header<'a>(request: &'a Request<'_>, key: &str) -> Result<Option<Cow<'a, str>>, String> {
    request
        .headers()
        .get(key)
        .map(|value| {
            percent_encoding::percent_decode(value.as_bytes())
                .decode_utf8()
                .map_err(|_| "Caminho de gravação inválido.".into())
        })
        .transpose()
}

fn request_bytes<'a>(request: &'a Request<'_>) -> Result<Cow<'a, [u8]>, String> {
    Ok(match request.body() {
        InvokeBody::Raw(data) => Cow::Borrowed(data.as_slice()),
        InvokeBody::Json(data) => Cow::Owned(
            data.as_array()
                .ok_or("Conteúdo para gravação inválido.")?
                .iter()
                .map(|value| {
                    value
                        .as_u64()
                        .and_then(|n| u8::try_from(n).ok())
                        .ok_or("Byte inválido.")
                })
                .collect::<Result<Vec<_>, _>>()?,
        ),
    })
}

#[tauri::command]
async fn save_atomic(window: tauri::Webview, request: Request<'_>) -> Result<(), String> {
    let destination = header(&request, "revisa-destination")?.ok_or("Destino não informado.")?;
    let extension = header(&request, "revisa-extension")?.ok_or("Extensão não informada.")?;
    let source_path = header(&request, "revisa-source")?;
    let source_hash = header(&request, "revisa-source-sha256")?;
    let source_size = header(&request, "revisa-source-size")?;
    let source = match (
        source_path.as_deref(),
        source_hash.as_deref(),
        source_size.as_deref(),
    ) {
        (Some(path), None, None) => Some(atomic_save::Source::Path(Path::new(path))),
        (None, Some(sha256), Some(size))
            if sha256.len() == 64 && sha256.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f')) =>
        {
            Some(atomic_save::Source::Contents {
                size: size
                    .parse()
                    .map_err(|_| "Tamanho do PDF de origem inválido.")?,
                sha256,
            })
        }
        (None, None, None) => None,
        _ => return Err("Identificação do PDF de origem inválida.".into()),
    };
    let path = Path::new(destination.as_ref());
    if !window.fs_scope().is_allowed(path) {
        return Err("Selecione o destino no diálogo de gravação.".into());
    }

    let bytes = request_bytes(&request)?;
    atomic_save::save(path, &extension, source, &bytes)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            save_atomic,
            drafts::draft_fingerprint,
            drafts::draft_read,
            drafts::draft_put,
            drafts::draft_remove
        ])
        .run(tauri::generate_context!())
        .expect("Falha ao iniciar RevisaStruct");
}
