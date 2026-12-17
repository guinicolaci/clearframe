use jwalk::WalkDir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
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

pub fn categorize_extension(path: &Path) -> FileCategory {
    let norm = path.to_string_lossy().to_ascii_lowercase();
    if norm.contains("\\steamapps\\")
        || norm.contains("\\epic games\\")
        || norm.contains("\\riot games\\")
        || norm.contains("\\xboxgames\\")
    {
        return FileCategory::Games;
    }

    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return FileCategory::Other;
    };
    match ext.to_ascii_lowercase().as_str() {
        "mp4" | "mkv" | "avi" | "mov" | "webm" | "wmv" | "flv" => FileCategory::Video,
        "pak" | "vpk" | "wad" | "uasset" | "bik" | "bk2" | "rpf" | "bsa" | "ba2" => {
            FileCategory::Games
        }
        "zip" | "rar" | "7z" | "tar" | "gz" | "xz" | "iso" | "cab" => FileCategory::Archives,
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "psd" | "svg" | "tiff" => {
            FileCategory::Images
        }
        "mp3" | "wav" | "flac" | "ogg" | "aac" | "m4a" => FileCategory::Audio,
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "md" => {
            FileCategory::Documents
        }
        "rs" | "ts" | "tsx" | "js" | "jsx" | "py" | "cs" | "cpp" | "c" | "h" | "json" | "toml"
        | "yaml" | "yml" | "html" | "css" => FileCategory::Code,
        "exe" | "msi" | "msix" | "bat" | "ps1" | "cmd" => FileCategory::Executables,
        "sys" | "dll" | "drv" | "mui" | "cat" | "etl" | "evtx" => FileCategory::System,
        _ => FileCategory::Other,
    }
}

/// Compact arena node so scanning large drives stays memory-efficient.
struct ArenaNode {
    name: String,
    path: PathBuf,
    is_dir: bool,
    size_bytes: u64,
    file_count: u64,
    category: FileCategory,
    children: Vec<usize>,
}

fn compute_totals(arena: &mut [ArenaNode], idx: usize) -> (u64, u64) {
    if !arena[idx].is_dir {
        return (arena[idx].size_bytes, 1);
    }
    let child_indices = arena[idx].children.clone();
    let mut sum_bytes = 0u64;
    let mut sum_files = 0u64;
    let mut cat_bytes: HashMap<u8, u64> = HashMap::new();

    for c_idx in child_indices {
        let (cb, cf) = compute_totals(arena, c_idx);
        sum_bytes = sum_bytes.saturating_add(cb);
        sum_files = sum_files.saturating_add(cf);
        let cat_key = arena[c_idx].category as u8;
        *cat_bytes.entry(cat_key).or_insert(0) += cb;
    }

    arena[idx].size_bytes = sum_bytes;
    arena[idx].file_count = sum_files;

    // Assign dominant file category to directory for treemap coloring
    if let Some((&best_key, _)) = cat_bytes.iter().max_by_key(|(_, v)| *v) {
        arena[idx].category = match best_key {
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
    }

    (sum_bytes, sum_files)
}

fn export_tree(
    arena: &[ArenaNode],
    idx: usize,
    depth: usize,
    max_depth: usize,
    max_children: usize,
    id_map: &mut HashMap<String, String>,
) -> DiskNode {
    let node = &arena[idx];
    let node_id = format!("n{idx}");
    let path_str = node.path.to_string_lossy().to_string();
    id_map.insert(node_id.clone(), path_str.clone());

    let mut children_out = Vec::new();
    if node.is_dir && depth < max_depth && !node.children.is_empty() {
        let mut sorted = node.children.clone();
        sorted.sort_by(|a, b| arena[*b].size_bytes.cmp(&arena[*a].size_bytes));

        let mut other_bytes = 0u64;
        let mut other_files = 0u64;

        for (pos, c_idx) in sorted.into_iter().enumerate() {
            let child = &arena[c_idx];
            if child.size_bytes == 0 {
                continue;
            }
            if pos < max_children {
                children_out.push(export_tree(
                    arena,
                    c_idx,
                    depth + 1,
                    max_depth,
                    if depth == 0 { 60 } else { 30 },
                    id_map,
                ));
            } else {
                other_bytes = other_bytes.saturating_add(child.size_bytes);
                other_files = other_files.saturating_add(child.file_count.max(1));
            }
        }

        if other_bytes > 0 {
            children_out.push(DiskNode {
                id: format!("agg_{idx}"),
                name: format!("Outros itens menores ({other_files})"),
                path: path_str.clone(),
                is_dir: false,
                size_bytes: other_bytes,
                file_count: other_files,
                category: FileCategory::Other,
                risk: RiskLevel::Critical, // Aggregate pseudo-node cannot be deleted directly
                children: Vec::new(),
            });
        }
    }

    DiskNode {
        id: node_id,
        name: node.name.clone(),
        path: path_str,
        is_dir: node.is_dir,
        size_bytes: node.size_bytes,
        file_count: node.file_count,
        category: node.category,
        risk: classify_path(&node.path),
        children: children_out,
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

    let mut arena = vec![ArenaNode {
        name: root_name,
        path: root_path.clone(),
        is_dir: true,
        size_bytes: 0,
        file_count: 0,
        category: FileCategory::Other,
        children: Vec::new(),
    }];
    let mut path_to_idx: HashMap<PathBuf, usize> = HashMap::new();
    path_to_idx.insert(root_path.clone(), 0);

    let mut scanned_files = 0u64;
    let mut scanned_dirs = 0u64;
    let mut scanned_bytes = 0u64;
    let mut skipped_permission = 0u64;
    let mut skipped_reparse = 0u64;
    let mut last_emit = Instant::now();

    // Limit total indexed nodes to prevent OOM on huge drives while still accumulating directory sizes accurately
    const MAX_DETAILED_NODES: usize = 350_000;

    let walker = WalkDir::new(&root_path)
        .follow_links(false)
        .skip_hidden(false)
        .sort(false);

    for entry_res in walker {
        if cancel_flag.load(Ordering::Relaxed) {
            break;
        }
        let Ok(entry) = entry_res else {
            skipped_permission += 1;
            continue;
        };
        let p = entry.path();
        if p == root_path {
            continue;
        }
        if is_symlink_or_reparse(&p) {
            skipped_reparse += 1;
            continue;
        }

        let Some(parent) = p.parent() else {
            continue;
        };

        // Ensure parent chain exists in arena
        let parent_idx = if let Some(&idx) = path_to_idx.get(parent) {
            idx
        } else {
            0
        };

        let is_dir = entry.file_type().is_dir();
        let file_name = entry.file_name().to_string_lossy().to_string();

        if is_dir {
            scanned_dirs += 1;
            if arena.len() < MAX_DETAILED_NODES {
                let new_idx = arena.len();
                arena.push(ArenaNode {
                    name: file_name,
                    path: p.clone(),
                    is_dir: true,
                    size_bytes: 0,
                    file_count: 0,
                    category: FileCategory::Other,
                    children: Vec::new(),
                });
                arena[parent_idx].children.push(new_idx);
                path_to_idx.insert(p.clone(), new_idx);
            }
        } else {
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            scanned_files += 1;
            scanned_bytes = scanned_bytes.saturating_add(size);

            if arena.len() < MAX_DETAILED_NODES && size >= 64 * 1024 {
                let new_idx = arena.len();
                let cat = categorize_extension(&p);
                arena.push(ArenaNode {
                    name: file_name,
                    path: p.clone(),
                    is_dir: false,
                    size_bytes: size,
                    file_count: 1,
                    category: cat,
                    children: Vec::new(),
                });
                arena[parent_idx].children.push(new_idx);
            } else {
                // Accumulate tiny files directly into parent folder to save RAM
                arena[parent_idx].size_bytes = arena[parent_idx].size_bytes.saturating_add(size);
                arena[parent_idx].file_count = arena[parent_idx].file_count.saturating_add(1);
            }
        }

        if last_emit.elapsed().as_millis() >= 150 {
            let _ = app.emit(
                "disk-scan-progress",
                DiskScanProgress {
                    scan_id: scan_id.clone(),
                    scanned_files,
                    scanned_dirs,
                    scanned_bytes,
                    current_path: p.to_string_lossy().to_string(),
                    done: false,
                    cancelled: false,
                },
            );
            last_emit = Instant::now();
        }
    }

    let was_cancelled = cancel_flag.load(Ordering::Relaxed);
    controller.unregister(&scan_id);

    // Fix recursive summation while preserving tiny-file sums already added to directories
    fn compute_totals_preserving_self(arena: &mut [ArenaNode], idx: usize) -> (u64, u64) {
        if !arena[idx].is_dir {
            return (arena[idx].size_bytes, 1);
        }
        let child_indices = arena[idx].children.clone();
        let mut sum_bytes = arena[idx].size_bytes;
        let mut sum_files = arena[idx].file_count;
        let mut cat_bytes: HashMap<u8, u64> = HashMap::new();

        for c_idx in child_indices {
            let (cb, cf) = compute_totals_preserving_self(arena, c_idx);
            sum_bytes = sum_bytes.saturating_add(cb);
            sum_files = sum_files.saturating_add(cf);
            let cat_key = arena[c_idx].category as u8;
            *cat_bytes.entry(cat_key).or_insert(0) += cb;
        }
        arena[idx].size_bytes = sum_bytes;
        arena[idx].file_count = sum_files;
        if let Some((&best_key, _)) = cat_bytes.iter().max_by_key(|(_, v)| *v) {
            arena[idx].category = match best_key {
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
        }
        (sum_bytes, sum_files)
    }

    let _ = compute_totals; // keep helper clean or unused warning free
    let (total_bytes, _) = compute_totals_preserving_self(&mut arena, 0);

    let mut id_map = HashMap::new();
    let root_export = export_tree(&arena, 0, 0, 5, 80, &mut id_map);

    // Build flat top-folders list sorted descending by size for quick inspection
    let mut folder_indices: Vec<usize> = arena
        .iter()
        .enumerate()
        .skip(1)
        .filter(|(_, n)| n.is_dir && n.size_bytes > 0)
        .map(|(i, _)| i)
        .collect();
    folder_indices.sort_by(|a, b| arena[*b].size_bytes.cmp(&arena[*a].size_bytes));
    folder_indices.truncate(50);

    let top_folders: Vec<DiskNode> = folder_indices
        .into_iter()
        .map(|i| {
            let n = &arena[i];
            let nid = format!("n{i}");
            let p_str = n.path.to_string_lossy().to_string();
            id_map.insert(nid.clone(), p_str.clone());
            DiskNode {
                id: nid,
                name: n.name.clone(),
                path: p_str,
                is_dir: true,
                size_bytes: n.size_bytes,
                file_count: n.file_count,
                category: n.category,
                risk: classify_path(&n.path),
                children: Vec::new(),
            }
        })
        .collect();

    plan_store.register_disk_scan_nodes(scan_id.clone(), id_map);

    let _ = app.emit(
        "disk-scan-progress",
        DiskScanProgress {
            scan_id: scan_id.clone(),
            scanned_files,
            scanned_dirs,
            scanned_bytes: total_bytes,
            current_path: root_path_str.to_string(),
            done: true,
            cancelled: was_cancelled,
        },
    );

    Ok(DiskScanResult {
        scan_id,
        root_path: root_path_str.to_string(),
        total_bytes,
        total_files: scanned_files,
        total_dirs: scanned_dirs,
        skipped_permission,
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
        return Err(format!("Bloqueado pela denylist: {reason}"));
    }
    if classify_path(&path) == RiskLevel::Critical {
        return Err("Itens críticos (🔴) são protegidos e não podem ser removidos.".into());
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
            let msg = format!("Não foi possível enviar para a Lixeira (arquivo em uso ou sem permissão): {e}");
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
