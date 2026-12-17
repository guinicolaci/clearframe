use std::fs;
use std::path::{Component, Path, PathBuf};
use thiserror::Error;

use super::denylist;

#[derive(Debug, Error)]
pub enum PathSafetyError {
    #[error("Caminho inválido contém navegação relativa ('..'): {0}")]
    PathTraversal(String),
    #[error("Link simbólico ou NTFS junction detectado e bloqueado: {0}")]
    ReparsePointBlocked(String),
    #[error("Caminho escapa do diretório raiz permitido: {0}")]
    OutsideAllowedRoot(String),
    #[error("Caminho bloqueado pela denylist ({reason}): {path}")]
    Denylisted { path: String, reason: String },
    #[error("Falha de I/O ao validar caminho: {0}")]
    Io(#[from] std::io::Error),
}

/// Rejects any path containing `..` components.
pub fn ensure_no_traversal(path: &Path) -> Result<(), PathSafetyError> {
    for comp in path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err(PathSafetyError::PathTraversal(
                path.to_string_lossy().to_string(),
            ));
        }
    }
    Ok(())
}

/// Checks whether a path is a symlink or Windows NTFS reparse point (junction/mount point).
pub fn is_symlink_or_reparse(path: &Path) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;
        if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
            return true;
        }
    }
    false
}

/// Validates that `target` is safe to remove inside `allowed_root`:
/// 1. No `..` traversal
/// 2. Not a symlink or junction (nor any intermediate component inside `allowed_root`)
/// 3. Canonicalized target stays strictly inside canonicalized `allowed_root`
/// 4. Not protected by the denylist
pub fn validate_safe_child(
    allowed_root: &Path,
    target: &Path,
) -> Result<PathBuf, PathSafetyError> {
    ensure_no_traversal(target)?;

    if is_symlink_or_reparse(target) {
        return Err(PathSafetyError::ReparsePointBlocked(
            target.to_string_lossy().to_string(),
        ));
    }

    if let Some(reason) = denylist::is_protected_path(target) {
        return Err(PathSafetyError::Denylisted {
            path: target.to_string_lossy().to_string(),
            reason: reason.to_string(),
        });
    }

    let canon_root = fs::canonicalize(allowed_root)?;
    let canon_target = fs::canonicalize(target)?;

    if !canon_target.starts_with(&canon_root) || canon_target == canon_root {
        return Err(PathSafetyError::OutsideAllowedRoot(
            target.to_string_lossy().to_string(),
        ));
    }

    if let Some(reason) = denylist::is_protected_path(&canon_target) {
        return Err(PathSafetyError::Denylisted {
            path: canon_target.to_string_lossy().to_string(),
            reason: reason.to_string(),
        });
    }

    Ok(canon_target)
}

/// Checks whether a file is currently locked by another process (cannot be opened for write).
pub fn is_file_locked(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    fs::OpenOptions::new().write(true).open(path).is_err()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn rejects_parent_traversal() {
        let bad = PathBuf::from(r"C:\Users\guilh\AppData\Local\Temp\..\..\Windows\System32");
        assert!(matches!(
            ensure_no_traversal(&bad),
            Err(PathSafetyError::PathTraversal(_))
        ));
    }

    #[test]
    fn validates_real_child_and_blocks_outside_root() {
        let root = tempdir().expect("tempdir");
        let outside = tempdir().expect("outside tempdir");

        let safe_file = root.path().join("cache.tmp");
        fs::write(&safe_file, b"hello").expect("write");

        let outside_file = outside.path().join("other.tmp");
        fs::write(&outside_file, b"world").expect("write");

        assert!(validate_safe_child(root.path(), &safe_file).is_ok());
        assert!(matches!(
            validate_safe_child(root.path(), &outside_file),
            Err(PathSafetyError::OutsideAllowedRoot(_))
        ));
        // Root itself must not be removed
        assert!(matches!(
            validate_safe_child(root.path(), root.path()),
            Err(PathSafetyError::OutsideAllowedRoot(_))
        ));
    }

    #[test]
    fn rejects_save_file_even_inside_temp_root() {
        let root = tempdir().expect("tempdir");
        let save_file = root.path().join("slot1.sav");
        fs::write(&save_file, b"save").expect("write");

        assert!(matches!(
            validate_safe_child(root.path(), &save_file),
            Err(PathSafetyError::Denylisted { .. })
        ));
    }
}
