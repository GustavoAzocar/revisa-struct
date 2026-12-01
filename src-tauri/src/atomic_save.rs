use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};
use tempfile::{Builder, NamedTempFile};

#[derive(Clone, Copy)]
pub enum Source<'a> {
    Path(&'a Path),
    Contents { size: u64, sha256: &'a str },
}

fn destination_path(path: &Path, extension: &str) -> Result<PathBuf, String> {
    if !matches!(extension, "pdf" | "revisa" | "revisakit")
        || !path.is_absolute()
        || !path
            .extension()
            .and_then(|suffix| suffix.to_str())
            .is_some_and(|suffix| suffix.eq_ignore_ascii_case(extension))
    {
        return Err(format!("Escolha um arquivo com extensão .{extension}."));
    }
    let parent = path.parent().ok_or("Pasta de destino inválida.")?;
    let file = path.file_name().ok_or("Nome de destino inválido.")?;
    let parent = parent.canonicalize().map_err(|error| error.to_string())?;
    Ok(parent.join(file))
}

fn validate_target(path: &Path, source: Option<Source<'_>>) -> Result<(), String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.to_string()),
    };
    if !metadata.is_file() {
        return Err("O destino precisa ser um arquivo regular.".into());
    }
    let same_source = match source {
        Some(Source::Path(source)) => match same_file::is_same_file(source, path) {
            Ok(same) => same,
            Err(error) if error.kind() == io::ErrorKind::NotFound => false,
            Err(error) => return Err(error.to_string()),
        },
        Some(Source::Contents { size, sha256 }) if metadata.len() == size => {
            let mut file = fs::File::open(path).map_err(|error| error.to_string())?;
            let mut hash = Sha256::new();
            io::copy(&mut file, &mut hash).map_err(|error| error.to_string())?;
            format!("{:x}", hash.finalize()) == sha256
        }
        _ => false,
    };
    if same_source {
        return Err("Escolha outro nome para preservar o PDF original.".into());
    }
    Ok(())
}

fn stage(path: &Path, bytes: &[u8]) -> io::Result<NamedTempFile> {
    let mut pending = Builder::new()
        .prefix(".revisastruct-")
        .suffix(".tmp")
        .tempfile_in(path.parent().ok_or(io::ErrorKind::InvalidInput)?)?;
    pending.write_all(bytes)?;
    pending.as_file().sync_all()?;
    Ok(pending)
}

pub fn save(
    path: &Path,
    extension: &str,
    source: Option<Source<'_>>,
    bytes: &[u8],
) -> Result<(), String> {
    let path = destination_path(path, extension)?;
    validate_target(&path, source)?;
    let pending =
        stage(&path, bytes).map_err(|error| format!("Falha ao preparar o arquivo: {error}"))?;
    validate_target(&path, source)?;
    commit(pending, &path).map_err(|error| format!("Falha ao substituir o arquivo: {error}"))
}

fn commit(pending: NamedTempFile, path: &Path) -> io::Result<()> {
    pending
        .persist(path)
        .map(|_| ())
        .map_err(|error| error.error)
}

pub fn replace_private(path: &Path, bytes: &[u8]) -> io::Result<()> {
    commit(stage(path, bytes)?, path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;
    use tempfile::tempdir;

    #[test]
    fn preserves_the_previous_file_if_aborted_before_replacing() {
        let folder = tempdir().unwrap();
        let target = folder.path().join("salva.revisa");
        fs::write(&target, b"anterior").unwrap();
        let pending = stage(&target, b"novo").unwrap();
        let temporary = pending.path().to_owned();
        assert_eq!(temporary.parent(), target.parent());
        drop(pending);
        assert!(!temporary.exists());
        assert_eq!(fs::read(&target).unwrap(), b"anterior");
    }

    #[test]
    fn refuses_the_original_and_hard_link_aliases() {
        let folder = tempdir().unwrap();
        let original = folder.path().join("original.pdf");
        let alias = folder.path().join("alias.PDF");
        fs::write(&original, b"projeto").unwrap();
        fs::hard_link(&original, &alias).unwrap();
        for target in [&original, &alias] {
            let error =
                save(target, "pdf", Some(Source::Path(&original)), b"exportado").unwrap_err();
            assert!(error.contains("preservar o PDF original"));
        }
        assert_eq!(fs::read(&original).unwrap(), b"projeto");
        assert_eq!(fs::read(&alias).unwrap(), b"projeto");
    }

    #[test]
    fn refuses_a_wrong_extension_and_a_directory() {
        let folder = tempdir().unwrap();
        assert!(save(&folder.path().join("saida.pdf"), "revisa", None, b"").is_err());
        let directory = folder.path().join("saida.revisa");
        fs::create_dir(&directory).unwrap();
        assert!(save(&directory, "revisa", None, b"").is_err());
    }

    #[test]
    fn atomically_replaces_a_library_kit() {
        let folder = tempdir().unwrap();
        let kit = folder.path().join("Biblioteca.revisakit");
        save(&kit, "revisakit", None, br#"{"items":[]}"#).unwrap();
        let expected = br#"{"items":["novo"]}"#;
        save(&kit, "revisakit", None, expected).unwrap();
        assert_eq!(fs::read(&kit).unwrap(), expected);
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[test]
    fn protects_the_source_pdf_from_a_reopened_review_without_its_path() {
        let folder = tempdir().unwrap();
        let original = folder.path().join("prancha-r00.pdf");
        let other = folder.path().join("devolutiva.pdf");
        let pdf = b"%PDF-original";
        fs::write(&original, pdf).unwrap();
        fs::write(&other, b"%PDF-distinto").unwrap();
        let sha256 = format!("{:x}", Sha256::digest(pdf));
        let source = Some(Source::Contents {
            size: pdf.len() as u64,
            sha256: &sha256,
        });
        assert!(save(&original, "pdf", source, b"novo")
            .unwrap_err()
            .contains("preservar"));
        save(&other, "pdf", source, b"novo").unwrap();
        assert_eq!(fs::read(&original).unwrap(), pdf);
        assert_eq!(fs::read(&other).unwrap(), b"novo");
    }

    #[cfg(unix)]
    #[test]
    fn protects_the_original_through_a_directory_symlink() {
        use std::os::unix::fs::symlink;
        let folder = tempdir().unwrap();
        let directory = folder.path().join("pranchas");
        fs::create_dir(&directory).unwrap();
        let original = directory.join("original.pdf");
        fs::write(&original, b"projeto").unwrap();
        let alias = folder.path().join("mesma-pasta");
        symlink(&directory, &alias).unwrap();
        assert!(save(
            &alias.join("original.pdf"),
            "pdf",
            Some(Source::Path(&original)),
            b"outro",
        )
        .is_err());
        assert_eq!(fs::read(&original).unwrap(), b"projeto");
        assert_eq!(fs::read_dir(directory).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn failed_unix_rename_does_not_replace_the_previous_file() {
        let folder = tempdir().unwrap();
        let target = folder.path().join("anterior.revisa");
        fs::write(&target, b"anterior").unwrap();
        let pending = stage(&target, b"novo").unwrap();
        fs::remove_file(pending.path()).unwrap();
        assert!(commit(pending, &target).is_err());
        assert_eq!(fs::read(&target).unwrap(), b"anterior");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[test]
    fn concurrent_replacements_leave_one_complete_file() {
        let folder = tempdir().unwrap();
        let path = folder.path().join("saida.revisa");
        let first = vec![1u8; 240_000];
        let second = vec![2u8; 192_000];
        thread::scope(|scope| {
            let a = scope.spawn(|| save(&path, "revisa", None, &first));
            let b = scope.spawn(|| save(&path, "revisa", None, &second));
            assert!(a.join().unwrap().is_ok() || b.join().unwrap().is_ok());
        });
        let stored = fs::read(&path).unwrap();
        assert!(stored == first || stored == second);
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[cfg(windows)]
    #[test]
    fn locked_windows_destination_preserves_the_previous_file() {
        use std::os::windows::fs::OpenOptionsExt;
        let folder = tempdir().unwrap();
        let target = folder.path().join("ocupado.revisa");
        fs::write(&target, b"anterior").unwrap();
        let lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&target)
            .unwrap();
        assert!(save(&target, "revisa", None, b"novo").is_err());
        drop(lock);
        assert_eq!(fs::read(&target).unwrap(), b"anterior");
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }
}
