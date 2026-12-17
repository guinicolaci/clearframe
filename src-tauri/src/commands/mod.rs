use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::apps::{self, DebloatActionResult, OneDriveStatus, RemovableApp};
use crate::audit::{self, AuditEntry, BackupSummary, RemovedAppRecord};
use crate::cleaner::{self, CleanupExecutionReport};
use crate::disk::{self, DiskScanController, DiskScanResult};
use crate::laptop::{self, LaptopDiagnostics};
use crate::safety::paths::ensure_no_traversal;
use crate::safety::plan::{CleanupCategory, CleanupPlan, PlanStore};
use crate::safety::risk::{explain_path_ptbr, CanIDeleteAnswer, RiskLevel};
use crate::startup::{self, BeforeGamePlan, InstalledProgram, ProcessItem, StartupItem};
use crate::system::elevation::{hidden_command, relaunch_as_admin as do_relaunch_admin};
use crate::system::hardware::{self, LiveMetrics, LiveMetricsState, SystemOverview};
use crate::system::power::{self, PowerAndGamingState};
use crate::system::visuals::{self, VisualEffectsInput, VisualEffectsState};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SimpleActionResponse {
    pub success: bool,
    pub message: String,
    pub command: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashResponse {
    pub success: bool,
    pub message: String,
    pub path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BeforeGameExecResponse {
    pub closed_count: usize,
    pub freed_bytes: u64,
    pub failures: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualsApplyResponse {
    pub success: bool,
    pub needs_explorer_restart: bool,
    pub message: String,
    pub command: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualsRestoreResponse {
    pub success: bool,
    pub needs_explorer_restart: bool,
    pub message: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplorerRestartResponse {
    pub success: bool,
    pub message: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandOutputResponse {
    pub success: bool,
    pub command: String,
    pub output: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputOnlyResponse {
    pub success: bool,
    pub output: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatteryReportResponse {
    pub success: bool,
    pub path: String,
    pub command: String,
}

#[tauri::command]
pub async fn get_system_overview() -> Result<SystemOverview, String> {
    tauri::async_runtime::spawn_blocking(hardware::get_system_overview)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_live_metrics(state: State<'_, LiveMetricsState>) -> LiveMetrics {
    state.sample()
}

#[tauri::command]
pub fn relaunch_as_admin(app: AppHandle, reason: String) -> Result<(), String> {
    audit::record_audit(
        "system",
        "relaunch_as_admin",
        "Start-Process Clearframe.exe -Verb RunAs",
        RiskLevel::Safe,
        false,
        true,
        &format!("Elevação solicitada pelo usuário: {reason}"),
        true,
    );
    do_relaunch_admin()?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn open_recycle_bin() -> Result<(), String> {
    hidden_command("explorer.exe")
        .arg("shell:RecycleBinFolder")
        .spawn()
        .map_err(|e| format!("Falha ao abrir a Lixeira do Windows: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn open_windows_apps_settings() -> Result<(), String> {
    hidden_command("cmd")
        .args(["/C", "start", "", "ms-settings:appsfeatures"])
        .spawn()
        .map_err(|e| format!("Falha ao abrir Configurações de Apps do Windows: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn launch_program_uninstaller(program_id: String) -> Result<SimpleActionResponse, String> {
    let (success, message, command) = startup::launch_program_uninstaller(&program_id)?;
    Ok(SimpleActionResponse {
        success,
        message,
        command,
    })
}

#[tauri::command]
pub fn open_in_explorer(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    ensure_no_traversal(&p).map_err(|e| e.to_string())?;
    if !p.exists() {
        return Err("Caminho não existe mais.".into());
    }
    let arg = if p.is_dir() {
        vec![path]
    } else {
        vec![format!("/select,{path}")]
    };
    hidden_command("explorer.exe")
        .args(&arg)
        .spawn()
        .map_err(|e| format!("Falha ao abrir Explorer: {e}"))?;
    Ok(())
}

/// Only opens explicitly allowlisted official vendor / Microsoft Store HTTPS URLs.
#[tauri::command]
pub fn open_allowed_url(app: AppHandle, url: String) -> Result<(), String> {
    const ALLOWED_PREFIXES: &[&str] = &[
        "https://www.nvidia.com/",
        "https://www.amd.com/",
        "https://www.intel.com.br/",
        "https://www.intel.com/",
        "https://apps.microsoft.com/",
        "https://www.microsoft.com/",
        "https://github.com/",
    ];
    if !ALLOWED_PREFIXES.iter().any(|p| url.starts_with(p)) {
        return Err("URL não permitida pela política offline do Clearframe.".into());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

// --- Phase 1: Cleanup ---

#[tauri::command]
pub async fn scan_cleanup(
    store: State<'_, PlanStore>,
    categories: Vec<CleanupCategory>,
    include_dev: bool,
) -> Result<CleanupPlan, String> {
    Ok(cleaner::create_cleanup_plan(&store, &categories, include_dev))
}

#[tauri::command]
pub async fn execute_cleanup_plan(
    store: State<'_, PlanStore>,
    plan_id: String,
    selected_item_ids: Vec<String>,
) -> Result<CleanupExecutionReport, String> {
    cleaner::execute_validated_plan(&store, &plan_id, &selected_item_ids)
}

// --- Phase 2: WinDirStat Disk Analyzer ---

#[tauri::command]
pub async fn start_disk_scan(
    app: AppHandle,
    controller: State<'_, DiskScanController>,
    plan_store: State<'_, PlanStore>,
    root_path: String,
) -> Result<DiskScanResult, String> {
    tokio::task::block_in_place(|| disk::scan_disk(&app, &controller, &plan_store, &root_path))
}

#[tauri::command]
pub fn cancel_disk_scan(controller: State<'_, DiskScanController>, scan_id: String) {
    controller.cancel(&scan_id);
}

#[tauri::command]
pub fn explain_path(path: String) -> Result<CanIDeleteAnswer, String> {
    let p = PathBuf::from(&path);
    ensure_no_traversal(&p).map_err(|e| e.to_string())?;
    Ok(explain_path_ptbr(&p))
}

#[tauri::command]
pub fn trash_scanned_item(
    plan_store: State<'_, PlanStore>,
    scan_id: String,
    node_id: String,
) -> Result<TrashResponse, String> {
    let (success, message, path) = disk::trash_scanned_node(&plan_store, &scan_id, &node_id)?;
    Ok(TrashResponse {
        success,
        message,
        path,
    })
}

// --- Phase 3: Startup & Processes ---

#[tauri::command]
pub async fn list_startup_items() -> Result<Vec<StartupItem>, String> {
    tauri::async_runtime::spawn_blocking(startup::list_startup_items)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn toggle_startup_item(id: String, enable: bool) -> Result<SimpleActionResponse, String> {
    let (success, message, command) = startup::toggle_startup_item(&id, enable)?;
    Ok(SimpleActionResponse {
        success,
        message,
        command,
    })
}

#[tauri::command]
pub async fn list_running_processes() -> Result<Vec<ProcessItem>, String> {
    tauri::async_runtime::spawn_blocking(startup::list_running_processes)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_before_game_plan(
    store: State<'_, PlanStore>,
    excluded_names: Vec<String>,
) -> BeforeGamePlan {
    startup::create_before_game_plan(&store, &excluded_names)
}

#[tauri::command]
pub fn execute_before_game_plan(
    store: State<'_, PlanStore>,
    plan_id: String,
    pids: Vec<u32>,
) -> Result<BeforeGameExecResponse, String> {
    let (closed_count, freed_bytes, failures) =
        startup::execute_before_game_plan(&store, &plan_id, &pids)?;
    Ok(BeforeGameExecResponse {
        closed_count,
        freed_bytes,
        failures,
    })
}

#[tauri::command]
pub async fn list_installed_programs() -> Result<Vec<InstalledProgram>, String> {
    tauri::async_runtime::spawn_blocking(startup::list_installed_programs)
        .await
        .map_err(|e| e.to_string())
}

// --- Phase 4: Native Apps Debloat & Reinstall ---

#[tauri::command]
pub async fn list_removable_apps() -> Result<Vec<RemovableApp>, String> {
    tauri::async_runtime::spawn_blocking(apps::list_removable_apps)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn check_onedrive_status() -> OneDriveStatus {
    apps::check_onedrive_status()
}

#[tauri::command]
pub async fn remove_native_app(
    app_id: String,
    create_restore_point: bool,
    force: bool,
) -> Result<DebloatActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        apps::remove_native_app(&app_id, create_restore_point, force)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn list_removed_apps_history() -> Vec<RemovedAppRecord> {
    apps::list_removed_apps_history()
}

#[tauri::command]
pub async fn reinstall_removed_app(record_id: String) -> Result<DebloatActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || apps::reinstall_removed_app(&record_id))
        .await
        .map_err(|e| e.to_string())?
}

// --- Phase 5: Power, Gaming & Appearance ---

#[tauri::command]
pub async fn get_power_and_gaming_state() -> Result<PowerAndGamingState, String> {
    tauri::async_runtime::spawn_blocking(power::get_power_and_gaming_state)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_power_plan(
    guid: String,
    create_restore_point: bool,
) -> Result<SimpleActionResponse, String> {
    let (success, command, message) =
        tauri::async_runtime::spawn_blocking(move || power::set_power_plan(&guid, create_restore_point))
            .await
            .map_err(|e| e.to_string())??;
    Ok(SimpleActionResponse {
        success,
        message,
        command,
    })
}

#[tauri::command]
pub async fn restore_power_defaults() -> Result<SimpleActionResponse, String> {
    let (success, command, message) = tauri::async_runtime::spawn_blocking(power::restore_power_defaults)
        .await
        .map_err(|e| e.to_string())??;
    Ok(SimpleActionResponse {
        success,
        message,
        command,
    })
}

#[tauri::command]
pub fn get_visual_effects_state() -> VisualEffectsState {
    visuals::get_visual_effects_state()
}

#[tauri::command]
pub async fn apply_visual_effects(
    profile: String,
    custom: VisualEffectsInput,
    create_restore_point: bool,
) -> Result<VisualsApplyResponse, String> {
    let (success, needs_explorer_restart, message, command) =
        tauri::async_runtime::spawn_blocking(move || {
            visuals::apply_visual_effects(&profile, &custom, create_restore_point)
        })
        .await
        .map_err(|e| e.to_string())??;
    Ok(VisualsApplyResponse {
        success,
        needs_explorer_restart,
        message,
        command,
    })
}

#[tauri::command]
pub fn restore_visual_effects_default() -> Result<VisualsRestoreResponse, String> {
    let (success, needs_explorer_restart, message) = visuals::restore_visual_effects_default()?;
    Ok(VisualsRestoreResponse {
        success,
        needs_explorer_restart,
        message,
    })
}

#[tauri::command]
pub fn restart_explorer() -> Result<ExplorerRestartResponse, String> {
    let (success, message) = visuals::restart_explorer()?;
    Ok(ExplorerRestartResponse { success, message })
}

// --- Phase 6: Old Laptop Module ---

#[tauri::command]
pub async fn get_laptop_diagnostics() -> Result<LaptopDiagnostics, String> {
    tauri::async_runtime::spawn_blocking(laptop::get_laptop_diagnostics)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn run_ssd_trim(drive_letter: String) -> Result<CommandOutputResponse, String> {
    let (success, command, output) =
        tauri::async_runtime::spawn_blocking(move || laptop::run_ssd_trim(&drive_letter))
            .await
            .map_err(|e| e.to_string())??;
    Ok(CommandOutputResponse {
        success,
        command,
        output,
    })
}

#[tauri::command]
pub async fn toggle_hdd_service(
    service: String,
    enable: bool,
    create_restore_point: bool,
) -> Result<CommandOutputResponse, String> {
    let (success, command, output) = tauri::async_runtime::spawn_blocking(move || {
        laptop::toggle_hdd_service(&service, enable, create_restore_point)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(CommandOutputResponse {
        success,
        command,
        output,
    })
}

#[tauri::command]
pub async fn restore_laptop_services() -> Result<OutputOnlyResponse, String> {
    let (success, output) = tauri::async_runtime::spawn_blocking(laptop::restore_laptop_services)
        .await
        .map_err(|e| e.to_string())??;
    Ok(OutputOnlyResponse { success, output })
}

#[tauri::command]
pub async fn set_max_processor_state(percent: u32) -> Result<SimpleActionResponse, String> {
    let (success, command, message) =
        tauri::async_runtime::spawn_blocking(move || laptop::set_max_processor_state(percent))
            .await
            .map_err(|e| e.to_string())??;
    Ok(SimpleActionResponse {
        success,
        message,
        command,
    })
}

#[tauri::command]
pub async fn generate_battery_report() -> Result<BatteryReportResponse, String> {
    let (success, path, command) = tauri::async_runtime::spawn_blocking(laptop::generate_battery_report)
        .await
        .map_err(|e| e.to_string())??;
    Ok(BatteryReportResponse {
        success,
        path,
        command,
    })
}

#[tauri::command]
pub fn run_system_repair_command(app: AppHandle, kind: String) -> Result<String, String> {
    laptop::spawn_system_repair_command(app, &kind)
}

// --- Audit & Logs ---

#[tauri::command]
pub fn get_audit_logs(limit: usize) -> Vec<AuditEntry> {
    audit::read_audit_logs(limit)
}

#[tauri::command]
pub fn get_backup_summary() -> BackupSummary {
    audit::get_backup_summary()
}
