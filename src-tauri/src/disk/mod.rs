use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

use crate::audit::record_audit;
use crate::safety::denylist;
use crate::safety::paths::{ensure_no_traversal, is_symlink_or_reparse};
use crate::safety::plan::PlanStore;
use crate::safety::risk::{classify_path, RiskLevel};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FileCategory {
    Video,
    Games,
    Archives,
    Images,
    Audio,
    Documents,
    Code,
    Executables,
    System,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskNode {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub file_count: u64,
    pub category: FileCategory,
    pub risk: RiskLevel,
    pub children: Vec<DiskNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskScanProgress {
    pub scan_id: String,
    pub scanned_files: u64,
    pub scanned_dirs: u64,
    pub scanned_bytes: u64,
    pub current_path: String,
    pub done: bool,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskScanResult {
    pub scan_id: String,
    pub root_path: String,
    pub total_bytes: u64,
    pub total_files: u64,
    pub total_dirs: u64,
    pub skipped_permission: u64,
    pub skipped_reparse_points: u64,
    pub elapsed_ms: u64,
    pub root: DiskNode,
    pub top_folders: Vec<DiskNode>,
}

#[derive(Default)]
pub struct DiskScanController {
    active: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl DiskScanController {
    pub fn register(&self, scan_id: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut map) = self.active.lock() {
            map.insert(scan_id.to_string(), Arc::clone(&flag));
        }
        flag
    }

    pub fn cancel(&self, scan_id: &str) {
        if let Ok(map) = self.active.lock()
            && let Some(flag) = map.get(scan_id)
        {
            flag.store(true, Ordering::Relaxed);
        }
    }

    pub fn unregister(&self, scan_id: &str) {
        if let Ok(mut map) = self.active.lock() {
            map.remove(scan_id);
        }
    }
}

pub fn categorize_name(path_lower: &str, name: &str) -> FileCategory {
    if path_lower.contains("\\steamapps\\")
        || path_lower.contains("\\epic games\\")
        || path_lower.contains("\\riot games\\")
        || path_lower.contains("\\xboxgames\\")
    {
        return FileCategory::Games;
    }

    let Some(dot) = name.rfind('.') else {
        return FileCategory::Other;
    };
    let ext = &name[dot + 1..];
    if ext.eq_ignore_ascii_case("mp4")
        || ext.eq_ignore_ascii_case("mkv")
        || ext.eq_ignore_ascii_case("avi")
        || ext.eq_ignore_ascii_case("mov")
        || ext.eq_ignore_ascii_case("webm")
        || ext.eq_ignore_ascii_case("wmv")
    {
        FileCategory::Video
    } else if ext.eq_ignore_ascii_case("pak")
        || ext.eq_ignore_ascii_case("vpk")
        || ext.eq_ignore_ascii_case("wad")
        || ext.eq_ignore_ascii_case("uasset")
        || ext.eq_ignore_ascii_case("bik")
        || ext.eq_ignore_ascii_case("bk2")
        || ext.eq_ignore_ascii_case("rpf")
        || ext.eq_ignore_ascii_case("bsa")
        || ext.eq_ignore_ascii_case("ba2")
    {
        FileCategory::Games
    } else if ext.eq_ignore_ascii_case("zip")
        || ext.eq_ignore_ascii_case("rar")
        || ext.eq_ignore_ascii_case("7z")
        || ext.eq_ignore_ascii_case("tar")
        || ext.eq_ignore_ascii_case("gz")
        || ext.eq_ignore_ascii_case("iso")
        || ext.eq_ignore_ascii_case("cab")
    {
        FileCategory::Archives
    } else if ext.eq_ignore_ascii_case("png")
        || ext.eq_ignore_ascii_case("jpg")
        || ext.eq_ignore_ascii_case("jpeg")
        || ext.eq_ignore_ascii_case("webp")
        || ext.eq_ignore_ascii_case("gif")
        || ext.eq_ignore_ascii_case("psd")
        || ext.eq_ignore_ascii_case("bmp")
    {
        FileCategory::Images
    } else if ext.eq_ignore_ascii_case("mp3")
        || ext.eq_ignore_ascii_case("wav")
        || ext.eq_ignore_ascii_case("flac")
        || ext.eq_ignore_ascii_case("ogg")
        || ext.eq_ignore_ascii_case("aac")
    {
        FileCategory::Audio
    } else if ext.eq_ignore_ascii_case("pdf")
        || ext.eq_ignore_ascii_case("doc")
        || ext.eq_ignore_ascii_case("docx")
        || ext.eq_ignore_ascii_case("xls")
        || ext.eq_ignore_ascii_case("xlsx")
        || ext.eq_ignore_ascii_case("ppt")
        || ext.eq_ignore_ascii_case("pptx")
    {
        FileCategory::Documents
    } else if ext.eq_ignore_ascii_case("rs")
        || ext.eq_ignore_ascii_case("ts")
        || ext.eq_ignore_ascii_case("tsx")
        || ext.eq_ignore_ascii_case("js")
        || ext.eq_ignore_ascii_case("py")
        || ext.eq_ignore_ascii_case("cs")
        || ext.eq_ignore_ascii_case("cpp")
        || ext.eq_ignore_ascii_case("json")
    {
        FileCategory::Code
    } else if ext.eq_ignore_ascii_case("exe")
        || ext.eq_ignore_ascii_case("msi")
        || ext.eq_ignore_ascii_case("msix")
    {
        FileCategory::Executables
    } else if ext.eq_ignore_ascii_case("sys")
        || ext.eq_ignore_ascii_case("dll")
        || ext.eq_ignore_ascii_case("drv")
        || ext.eq_ignore_ascii_case("etl")
        || ext.eq_ignore_ascii_case("evtx")
    {
        FileCategory::System
    } else {
        FileCategory::Other
    }
}

struct ScanCounters {
    files: AtomicU64,
    dirs: AtomicU64,
    bytes: AtomicU64,
    skipped_perm: AtomicU64,
    skipped_reparse: AtomicU64,
    cancel: Arc<AtomicBool>,
    last_emit: Mutex<Instant>,
    app: AppHandle,
    scan_id: String,
}

impl ScanCounters {
    fn maybe_emit(&self, current_path: &Path) {
        if let Ok(mut guard) = self.last_emit.try_lock()
            && guard.elapsed().as_millis() >= 140
        {
            *guard = Instant::now();
            let _ = self.app.emit(
                "disk-scan-progress",
                DiskScanProgress {
                    scan_id: self.scan_id.clone(),
                    scanned_files: self.files.load(Ordering::Relaxed),
                    scanned_dirs: self.dirs.load(Ordering::Relaxed),
                    scanned_bytes: self.bytes.load(Ordering::Relaxed),
                    current_path: current_path.to_string_lossy().to_string(),
                    done: false,
                    cancelled: false,
                },
            );
        }
    }
}

struct RawNode {
    name: String,
    path: PathBuf,
    is_dir: bool,
    size_bytes: u64,
    file_count: u64,
    category: FileCategory,
    children: Vec<RawNode>,
}

/// Fast native Win32 directory enumeration using `FindFirstFileExW` with `FindExInfoBasic`
/// and `FIND_FIRST_EX_LARGE_FETCH` — fetches file size AND attributes (including reparse points)
/// in a single batched kernel call per directory with zero extra `stat()` syscalls per file!
type DirListing = (Vec<(String, PathBuf)>, Vec<(String, PathBuf, u64)>, u64);

#[cfg(windows)]
fn read_dir_fast(dir: &Path) -> Result<DirListing, ()> {
    use std::ffi::OsString;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
    use windows_sys::Win32::Storage::FileSystem::{
        FindClose, FindExInfoBasic, FindExSearchNameMatch, FindFirstFileExW, FindNextFileW,
        FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT, FIND_FIRST_EX_LARGE_FETCH,
        WIN32_FIND_DATAW,
    };

    // Build extended-length wildcard query `\\?\C:\foo\*`
    let dir_str = dir.to_string_lossy();
    let base = if dir_str.starts_with(r"\\?\") {
        dir_str.trim_end_matches('\\').to_string()
    } else {
        format!(r"\\?\{}", dir_str.trim_end_matches('\\'))
    };
    let mut wide_pattern: Vec<u16> = OsString::from(format!(r"{base}\*"))
        .encode_wide()
        .collect();
    wide_pattern.push(0);

    let mut data: WIN32_FIND_DATAW = unsafe { std::mem::zeroed() };
    let handle = unsafe {
        FindFirstFileExW(
            wide_pattern.as_ptr(),
            FindExInfoBasic,
            (&mut data as *mut WIN32_FIND_DATAW).cast(),
            FindExSearchNameMatch,
            std::ptr::null(),
            FIND_FIRST_EX_LARGE_FETCH,
        )
    };

    if handle == INVALID_HANDLE_VALUE {
        return Err(());
    }

    let mut subdirs = Vec::new();
    let mut files = Vec::new();
    let mut reparse_count = 0u64;

    loop {
        let name_len = data
            .cFileName
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(data.cFileName.len());
        let name_os = OsString::from_wide(&data.cFileName[..name_len]);
        let name = name_os.to_string_lossy().to_string();

        if name != "." && name != ".." {
            let attrs = data.dwFileAttributes;
            if (attrs & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
                reparse_count += 1;
            } else if (attrs & FILE_ATTRIBUTE_DIRECTORY) != 0 {
                subdirs.push((name.clone(), dir.join(&name)));
            } else {
                let size = ((data.nFileSizeHigh as u64) << 32) | (data.nFileSizeLow as u64);
                files.push((name.clone(), dir.join(&name), size));
            }
        }

        let has_next = unsafe { FindNextFileW(handle, &mut data) };
        if has_next == 0 {
            break;
        }
    }

    unsafe {
        FindClose(handle);
    }

    Ok((subdirs, files, reparse_count))
}

#[cfg(not(windows))]
fn read_dir_fast(dir: &Path) -> Result<DirListing, ()> {
    let entries = std::fs::read_dir(dir).map_err(|_| ())?;
    let mut subdirs = Vec::new();
    let mut files = Vec::new();
    let mut reparse = 0u64;
    for entry in entries.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if let Ok(ft) = entry.file_type() {
            if ft.is_symlink() {
                reparse += 1;
            } else if ft.is_dir() {
                subdirs.push((name, p));
            } else if ft.is_file() {
                let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                files.push((name, p, size));
            }
        }
    }
    Ok((subdirs, files, reparse))
}

/// Parallel folder-first recursive scan using Rayon.
/// Keeps full folder hierarchy up to `KEEP_DEPTH` and aggregates direct files cleanly.
fn scan_dir_parallel(dir: &Path, name: String, depth: usize, counters: &ScanCounters) -> RawNode {
    if counters.cancel.load(Ordering::Relaxed) {
        return RawNode {
            name,
            path: dir.to_path_buf(),
            is_dir: true,
            size_bytes: 0,
            file_count: 0,
            category: FileCategory::Other,
            children: Vec::new(),
        };
    }

    counters.dirs.fetch_add(1, Ordering::Relaxed);
    if depth <= 3 {
        counters.maybe_emit(dir);
    }

    let Ok((subdirs, files, reparse)) = read_dir_fast(dir) else {
        counters.skipped_perm.fetch_add(1, Ordering::Relaxed);
        return RawNode {
            name,
            path: dir.to_path_buf(),
            is_dir: true,
            size_bytes: 0,
            file_count: 0,
            category: FileCategory::Other,
            children: Vec::new(),
        };
    };

    if reparse > 0 {
        counters.skipped_reparse.fetch_add(reparse, Ordering::Relaxed);
    }

    let mut direct_bytes = 0u64;
    let direct_file_count = files.len() as u64;
    let mut cat_bytes = [0u64; 10];
    let dir_lower = dir.to_string_lossy().to_ascii_lowercase();

    for (_, _, sz) in &files {
        direct_bytes = direct_bytes.saturating_add(*sz);
    }
    if direct_file_count > 0 {
        counters.files.fetch_add(direct_file_count, Ordering::Relaxed);
        counters.bytes.fetch_add(direct_bytes, Ordering::Relaxed);
    }

    // Recurse into subdirectories in parallel at shallow depths for maximum throughput without oversubscription
    let sub_nodes: Vec<RawNode> = if depth < 4 && subdirs.len() > 1 {
        subdirs
            .into_par_iter()
            .map(|(sname, spath)| scan_dir_parallel(&spath, sname, depth + 1, counters))
            .collect()
    } else {
        subdirs
            .into_iter()
            .map(|(sname, spath)| scan_dir_parallel(&spath, sname, depth + 1, counters))
            .collect()
    };

    let mut total_bytes = direct_bytes;
    let mut total_files = direct_file_count;

    for sn in &sub_nodes {
        total_bytes = total_bytes.saturating_add(sn.size_bytes);
        total_files = total_files.saturating_add(sn.file_count);
        cat_bytes[sn.category as usize] = cat_bytes[sn.category as usize].saturating_add(sn.size_bytes);
    }

    // Keep full subfolder structure up to depth 9 (so C:\Users\<user>\AppData\Local\...
    // and Steam\steamapps\common\... are all deeply subdivided!) while pruning tiny leaves at deep levels.
    let mut kept_children: Vec<RawNode> = Vec::new();
    const MAX_TREE_DEPTH: usize = 9;

    if depth < MAX_TREE_DEPTH {
        let min_subdir_bytes = if depth >= 5 { 2 * 1024 * 1024 } else { 1 };
        for sn in sub_nodes {
            if sn.size_bytes >= min_subdir_bytes {
                kept_children.push(sn);
            }
        }

        // Keep top direct files so both folders and huge files show up accurately
        let mut sorted_files = files;
        sorted_files.sort_unstable_by_key(|a| std::cmp::Reverse(a.2));
        let min_file_bytes = if depth >= 5 { 5 * 1024 * 1024 } else { 1024 * 1024 };
        for (idx, (fname, fpath, fsize)) in sorted_files.into_iter().enumerate() {
            let cat = categorize_name(&dir_lower, &fname);
            cat_bytes[cat as usize] = cat_bytes[cat as usize].saturating_add(fsize);
            if idx < 25 && fsize >= min_file_bytes {
                kept_children.push(RawNode {
                    name: fname,
                    path: fpath,
                    is_dir: false,
                    size_bytes: fsize,
                    file_count: 1,
                    category: cat,
                    children: Vec::new(),
                });
            }
        }

        kept_children.sort_unstable_by_key(|a| std::cmp::Reverse(a.size_bytes));
        kept_children.truncate(if depth == 0 {
            80
        } else if depth <= 4 {
            45
        } else {
            25
        });
    } else if direct_bytes > 0 {
        for (fname, _, fsize) in files.iter().take(30) {
            let cat = categorize_name(&dir_lower, fname);
            cat_bytes[cat as usize] = cat_bytes[cat as usize].saturating_add(*fsize);
        }
    }

    let dominant_idx = cat_bytes
        .iter()
        .enumerate()
        .max_by_key(|(_, v)| *v)
        .map(|(i, _)| i)
        .unwrap_or(9);

    let dominant_cat = match dominant_idx {
        0 => FileCategory::Video,
        1 => FileCategory::Games,
        2 => FileCategory::Archives,
        3 => FileCategory::Images,
        4 => FileCategory::Audio,
        5 => FileCategory::Documents,
        6 => FileCategory::Code,
        7 => FileCategory::Executables,
        8 => FileCategory::System,
        _ => FileCategory::Other,
    };

    RawNode {
        name,
        path: dir.to_path_buf(),
        is_dir: true,
        size_bytes: total_bytes,
        file_count: total_files,
        category: dominant_cat,
        children: kept_children,
    }
}

fn assign_ids_and_export(
    raw: RawNode,
    next_id: &mut usize,
    id_map: &mut HashMap<String, String>,
) -> DiskNode {
    let id = format!("n{}", *next_id);
    *next_id += 1;
    let path_str = raw.path.to_string_lossy().to_string();
    id_map.insert(id.clone(), path_str.clone());
    let risk = classify_path(&raw.path);

    let children: Vec<DiskNode> = raw
        .children
        .into_iter()
        .map(|c| assign_ids_and_export(c, next_id, id_map))
        .collect();

    DiskNode {
        id,
        name: raw.name,
        path: path_str,
        is_dir: raw.is_dir,
        size_bytes: raw.size_bytes,
        file_count: raw.file_count,
        category: raw.category,
        risk,
        children,
    }
}

fn collect_top_folders(node: &DiskNode, out: &mut Vec<DiskNode>) {
    for c in &node.children {
        if c.is_dir && c.size_bytes > 0 {
            out.push(DiskNode {
                id: c.id.clone(),
                name: c.name.clone(),
                path: c.path.clone(),
                is_dir: true,
                size_bytes: c.size_bytes,
                file_count: c.file_count,
                category: c.category,
                risk: c.risk,
                children: Vec::new(),
            });
            collect_top_folders(c, out);
        }
    }
}

pub fn scan_disk(
    app: &AppHandle,
    controller: &DiskScanController,
    plan_store: &PlanStore,
    root_path_str: &str,
) -> Result<DiskScanResult, String> {
    let root_path = PathBuf::from(root_path_str);
    ensure_no_traversal(&root_path).map_err(|e| e.to_string())?;
    if !root_path.exists() || !root_path.is_dir() {
        return Err(format!("Caminho inválido ou inacessível: {root_path_str}"));
    }

    let scan_id = Uuid::new_v4().to_string();
    let cancel_flag = controller.register(&scan_id);
    let started = Instant::now();

    let root_name = root_path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| root_path.to_string_lossy().to_string());

    let counters = ScanCounters {
        files: AtomicU64::new(0),
        dirs: AtomicU64::new(0),
        bytes: AtomicU64::new(0),
        skipped_perm: AtomicU64::new(0),
        skipped_reparse: AtomicU64::new(0),
        cancel: Arc::clone(&cancel_flag),
        last_emit: Mutex::new(Instant::now()),
        app: app.clone(),
        scan_id: scan_id.clone(),
    };

    let raw_root = scan_dir_parallel(&root_path, root_name, 0, &counters);
    let was_cancelled = cancel_flag.load(Ordering::Relaxed);
    controller.unregister(&scan_id);

    let mut next_id = 0usize;
    let mut id_map = HashMap::new();
    let root_export = assign_ids_and_export(raw_root, &mut next_id, &mut id_map);

    let mut top_folders = Vec::new();
    collect_top_folders(&root_export, &mut top_folders);
    top_folders.sort_unstable_by_key(|a| std::cmp::Reverse(a.size_bytes));
    top_folders.truncate(50);

    plan_store.register_disk_scan_nodes(scan_id.clone(), id_map);

    let total_files = counters.files.load(Ordering::Relaxed);
    let total_dirs = counters.dirs.load(Ordering::Relaxed);
    let skipped_perm = counters.skipped_perm.load(Ordering::Relaxed);
    let skipped_reparse = counters.skipped_reparse.load(Ordering::Relaxed);

    let _ = app.emit(
        "disk-scan-progress",
        DiskScanProgress {
            scan_id: scan_id.clone(),
            scanned_files: total_files,
            scanned_dirs: total_dirs,
            scanned_bytes: root_export.size_bytes,
            current_path: root_path_str.to_string(),
            done: true,
            cancelled: was_cancelled,
        },
    );

    Ok(DiskScanResult {
        scan_id,
        root_path: root_path_str.to_string(),
        total_bytes: root_export.size_bytes,
        total_files,
        total_dirs,
        skipped_permission: skipped_perm,
        skipped_reparse_points: skipped_reparse,
        elapsed_ms: started.elapsed().as_millis() as u64,
        root: root_export,
        top_folders,
    })
}

/// Safely moves a scanned node to the Windows Recycle Bin after full denylist + reparse revalidation.
pub fn trash_scanned_node(
    plan_store: &PlanStore,
    scan_id: &str,
    node_id: &str,
) -> Result<(bool, String, String), String> {
    let path_str = plan_store
        .resolve_disk_node(scan_id, node_id)
        .ok_or_else(|| "Item não pertence a um scan válido. Escaneie novamente.".to_string())?;
    let path = PathBuf::from(&path_str);

    ensure_no_traversal(&path).map_err(|e| e.to_string())?;
    if is_symlink_or_reparse(&path) {
        return Err("Links simbólicos e junctions não podem ser removidos por segurança.".into());
    }
    if let Some(reason) = denylist::is_protected_path(&path) {
        return Err(format!("Bloqueado pela lista de proteção: {reason}"));
    }
    if classify_path(&path) == RiskLevel::Critical {
        return Err("Itens críticos são protegidos e não podem ser removidos.".into());
    }

    match trash::delete(&path) {
        Ok(()) => {
            record_audit(
                "disk_analyzer",
                "move_to_trash",
                &format!("MoveToRecycleBin(\"{path_str}\")"),
                RiskLevel::Caution,
                false,
                true,
                "Enviado para a Lixeira do Windows com sucesso.",
                true,
            );
            Ok((
                true,
                "Item enviado para a Lixeira do Windows (recuperável).".to_string(),
                path_str,
            ))
        }
        Err(e) => {
            let msg = format!(
                "Não foi possível enviar para a Lixeira (arquivo em uso ou sem permissão): {e}"
            );
            record_audit(
                "disk_analyzer",
                "move_to_trash",
                &format!("MoveToRecycleBin(\"{path_str}\")"),
                RiskLevel::Caution,
                false,
                false,
                &msg,
                true,
            );
            Err(msg)
        }
    }
}
