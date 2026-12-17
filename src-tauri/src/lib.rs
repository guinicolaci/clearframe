pub mod apps;
pub mod audit;
pub mod cleaner;
pub mod commands;
pub mod disk;
pub mod laptop;
pub mod safety;
pub mod startup;
pub mod system;

use disk::DiskScanController;
use safety::plan::PlanStore;
use system::hardware::LiveMetricsState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(PlanStore::default())
        .manage(DiskScanController::default())
        .manage(LiveMetricsState::default())
        .invoke_handler(tauri::generate_handler![
            commands::get_system_overview,
            commands::get_live_metrics,
            commands::relaunch_as_admin,
            commands::open_in_explorer,
            commands::open_recycle_bin,
            commands::open_windows_apps_settings,
            commands::launch_program_uninstaller,
            commands::open_allowed_url,
            commands::scan_cleanup,
            commands::execute_cleanup_plan,
            commands::start_disk_scan,
            commands::cancel_disk_scan,
            commands::explain_path,
            commands::trash_scanned_item,
            commands::list_startup_items,
            commands::toggle_startup_item,
            commands::list_running_processes,
            commands::create_before_game_plan,
            commands::execute_before_game_plan,
            commands::list_installed_programs,
            commands::list_removable_apps,
            commands::check_onedrive_status,
            commands::remove_native_app,
            commands::list_removed_apps_history,
            commands::reinstall_removed_app,
            commands::get_power_and_gaming_state,
            commands::set_power_plan,
            commands::restore_power_defaults,
            commands::get_visual_effects_state,
            commands::apply_visual_effects,
            commands::restore_visual_effects_default,
            commands::restart_explorer,
            commands::get_laptop_diagnostics,
            commands::run_ssd_trim,
            commands::toggle_hdd_service,
            commands::restore_laptop_services,
            commands::set_max_processor_state,
            commands::generate_battery_report,
            commands::run_system_repair_command,
            commands::get_audit_logs,
            commands::get_backup_summary,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Clearframe application");
}
