use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use uuid::Uuid;

use crate::safety::risk::RiskLevel;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEntry {
    pub id: String,
    pub timestamp: DateTime<Utc>,
    pub module: String,
    pub action: String,
    pub command: String,
    pub risk: RiskLevel,
    pub dry_run: bool,
    pub success: bool,
    pub details: String,
    pub reversible: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemovedAppRecord {
    pub id: String,
    pub name: String,
    pub package_name: String,
    pub winget_id: Option<String>,
    pub store_url: Option<String>,
    pub removed_at: DateTime<Utc>,
    pub reinstall_command: String,
    pub restore_point_created: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VisualsBackup {
    pub visual_fx_setting: Option<u32>,
    pub enable_transparency: Option<u32>,
    pub min_animate: Option<String>,
    pub font_smoothing: Option<String>,
    pub icons_only: Option<u32>,
    pub user_preferences_mask: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PowerBackup {
    pub active_scheme_guid: Option<String>,
    pub max_processor_state_ac: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LaptopServicesBackup {
    pub wsearch_start: Option<u32>,
    pub sysmain_start: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BackupsState {
    pub power: Option<PowerBackup>,
    pub visuals: Option<VisualsBackup>,
    pub laptop_services: Option<LaptopServicesBackup>,
    pub removed_apps: Vec<RemovedAppRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSummary {
    pub has_power_backup: bool,
    pub has_visuals_backup: bool,
    pub has_laptop_services_backup: bool,
    pub removed_apps_count: usize,
    pub log_file_path: String,
}

pub fn app_data_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("Clearframe");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn audit_log_path() -> PathBuf {
    app_data_dir().join("audit.jsonl")
}

pub fn backups_path() -> PathBuf {
    app_data_dir().join("backups.json")
}

#[allow(clippy::too_many_arguments)]
pub fn record_audit(
    module: &str,
    action: &str,
    command: &str,
    risk: RiskLevel,
    dry_run: bool,
    success: bool,
    details: &str,
    reversible: bool,
) {
    let entry = AuditEntry {
        id: Uuid::new_v4().to_string(),
        timestamp: Utc::now(),
        module: module.to_string(),
        action: action.to_string(),
        command: command.to_string(),
        risk,
        dry_run,
        success,
        details: details.to_string(),
        reversible,
    };

    if let Ok(line) = serde_json::to_string(&entry)
        && let Ok(mut f) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(audit_log_path())
    {
        let _ = writeln!(f, "{line}");
    }
}

pub fn read_audit_logs(limit: usize) -> Vec<AuditEntry> {
    let path = audit_log_path();
    let Ok(file) = fs::File::open(path) else {
        return Vec::new();
    };
    let reader = BufReader::new(file);
    let mut entries: Vec<AuditEntry> = reader
        .lines()
        .map_while(Result::ok)
        .filter_map(|line| serde_json::from_str::<AuditEntry>(&line).ok())
        .collect();
    entries.reverse();
    entries.truncate(limit.clamp(1, 500));
    entries
}

pub fn load_backups() -> BackupsState {
    let path = backups_path();
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_backups(state: &BackupsState) -> Result<(), String> {
    let json = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    fs::write(backups_path(), json).map_err(|e| e.to_string())
}

pub fn get_backup_summary() -> BackupSummary {
    let state = load_backups();
    BackupSummary {
        has_power_backup: state.power.is_some(),
        has_visuals_backup: state.visuals.is_some(),
        has_laptop_services_backup: state.laptop_services.is_some(),
        removed_apps_count: state.removed_apps.len(),
        log_file_path: audit_log_path().to_string_lossy().to_string(),
    }
}
