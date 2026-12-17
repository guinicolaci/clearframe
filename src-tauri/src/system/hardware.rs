use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use sysinfo::{CpuRefreshKind, DiskKind, DiskRefreshKind, Disks, MemoryRefreshKind, RefreshKind, System};

use crate::cleaner::quick_reclaimable_estimate;
use crate::system::elevation::{is_elevated, run_powershell};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveMetrics {
    pub cpu_usage_percent: f32,
    pub ram_total_bytes: u64,
    pub ram_used_bytes: u64,
    pub ram_usage_percent: f64,
    pub process_count: usize,
    pub disks: Vec<DiskSummary>,
}

pub struct LiveMetricsState {
    sys: Mutex<System>,
    disks: Mutex<Disks>,
}

impl Default for LiveMetricsState {
    fn default() -> Self {
        let mut sys = System::new_with_specifics(
            RefreshKind::nothing()
                .with_cpu(CpuRefreshKind::everything())
                .with_memory(MemoryRefreshKind::everything()),
        );
        sys.refresh_cpu_usage();
        Self {
            sys: Mutex::new(sys),
            disks: Mutex::new(Disks::new_with_refreshed_list()),
        }
    }
}

impl LiveMetricsState {
    pub fn sample(&self) -> LiveMetrics {
        let disks_snapshot = if let Ok(mut disks) = self.disks.lock() {
            disks.refresh_specifics(true, DiskRefreshKind::nothing().with_storage());
            disks
                .list()
                .iter()
                .map(|d| {
                    let mount = d.mount_point().to_string_lossy().to_string();
                    let total = d.total_space();
                    let avail = d.available_space();
                    let used = total.saturating_sub(avail);
                    let free_pct = if total > 0 {
                        (avail as f64 / total as f64) * 100.0
                    } else {
                        0.0
                    };
                    let is_ssd = match d.kind() {
                        DiskKind::SSD => Some(true),
                        DiskKind::HDD => Some(false),
                        DiskKind::Unknown(_) => None,
                    };
                    DiskSummary {
                        mount_point: mount,
                        name: d.name().to_string_lossy().to_string(),
                        file_system: d.file_system().to_string_lossy().to_string(),
                        total_bytes: total,
                        available_bytes: avail,
                        used_bytes: used,
                        free_percent: free_pct,
                        is_ssd,
                    }
                })
                .collect()
        } else {
            Vec::new()
        };

        let Ok(mut sys) = self.sys.lock() else {
            return LiveMetrics {
                cpu_usage_percent: 0.0,
                ram_total_bytes: 0,
                ram_used_bytes: 0,
                ram_usage_percent: 0.0,
                process_count: 0,
                disks: disks_snapshot,
            };
        };
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        let ram_total = sys.total_memory();
        let ram_used = sys.used_memory();
        let ram_pct = if ram_total > 0 {
            (ram_used as f64 / ram_total as f64) * 100.0
        } else {
            0.0
        };
        LiveMetrics {
            cpu_usage_percent: sys.global_cpu_usage(),
            ram_total_bytes: ram_total,
            ram_used_bytes: ram_used,
            ram_usage_percent: ram_pct,
            process_count: sys.processes().len(),
            disks: disks_snapshot,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskSummary {
    pub mount_point: String,
    pub name: String,
    pub file_system: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub used_bytes: u64,
    pub free_percent: f64,
    pub is_ssd: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemOverview {
    pub hostname: String,
    pub os_version: String,
    pub cpu_name: String,
    pub cpu_cores: usize,
    pub cpu_usage_percent: f32,
    pub cpu_generation_hint: String,
    pub cpu_is_modern: bool,
    pub ram_total_bytes: u64,
    pub ram_used_bytes: u64,
    pub ram_usage_percent: f64,
    pub is_admin: bool,
    pub disks: Vec<DiskSummary>,
    pub reclaimable_estimate_bytes: u64,
}

/// Evaluates whether a CPU model is modern (where Windows Balanced plan handles boost clocks efficiently).
pub fn analyze_cpu_generation(cpu_name: &str) -> (bool, String) {
    let u = cpu_name.to_ascii_uppercase();

    // Intel Core Ultra (Meteor Lake / Arrow Lake+)
    if u.contains("CORE") && u.contains("ULTRA") {
        return (
            true,
            "Intel Core Ultra moderno — o plano Equilibrado gerencia clocks e boost de forma eficiente.".into(),
        );
    }

    // Intel Core i3/i5/i7/i9 generation extraction (e.g. i7-12700H -> 12, i5-7200U -> 7)
    for prefix in ["I9-", "I7-", "I5-", "I3-"] {
        if let Some(pos) = u.find(prefix) {
            let digits: String = u[pos + prefix.len()..]
                .chars()
                .take_while(|c| c.is_ascii_digit())
                .collect();
            if digits.len() >= 5 {
                // 10th to 14th+ gen
                let generation = &digits[..2];
                return (
                    true,
                    format!("Intel Core {generation}ª geração — processador moderno; mantenha o plano Equilibrado."),
                );
            } else if digits.len() == 4 {
                let generation: u32 = digits[..1].parse().unwrap_or(0);
                if generation >= 8 {
                    return (
                        true,
                        format!("Intel Core {generation}ª geração — plano Equilibrado recomendado na maioria dos casos."),
                    );
                } else if generation > 0 {
                    return (
                        false,
                        format!("Intel Core {generation}ª geração (mais antigo) — se notar demora para subir clock em jogos, Alto Desempenho pode ajudar (com mais calor/energia)."),
                    );
                }
            }
        }
    }

    // AMD Ryzen 3000/4000/5000/6000/7000/8000/9000+
    if u.contains("RYZEN") {
        for token in u.split_whitespace() {
            let digits: String = token.chars().take_while(|c| c.is_ascii_digit()).collect();
            if digits.len() == 4 {
                let series: u32 = digits[..1].parse().unwrap_or(0);
                if series >= 3 {
                    return (
                        true,
                        format!("AMD Ryzen série {series}000 — processador moderno; a própria AMD recomenda o plano Equilibrado."),
                    );
                } else if series > 0 {
                    return (
                        false,
                        format!("AMD Ryzen série {series}000 (1ª/2ª geração) — pode testar Alto Desempenho em jogos se notar queda de clock."),
                    );
                }
            }
        }
        return (
            true,
            "AMD Ryzen detectado — plano Equilibrado recomendado.".into(),
        );
    }

    if u.contains("CELERON") || u.contains("PENTIUM") || u.contains("ATHLON") || u.contains("FX-") {
        return (
            false,
            "Processador mais antigo ou de entrada — priorize limpeza de segundo plano e efeitos visuais leves.".into(),
        );
    }

    (
        true,
        "Processador padrão — o plano Equilibrado é o padrão recomendado pela Microsoft.".into(),
    )
}

/// Queries physical disk media types (SSD vs HDD) mapped to drive letters using PowerShell Storage module.
pub fn detect_drive_ssd_map() -> std::collections::HashMap<String, bool> {
    let mut map = std::collections::HashMap::new();
    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
Get-Partition | Where-Object { $_.DriveLetter } | ForEach-Object {
    $disk = Get-PhysicalDisk | Where-Object { $_.DeviceId -eq $_.DiskNumber -or $_.DeviceId -eq "$($_.DiskNumber)" } | Select-Object -First 1
    if (-not $disk) {
        $d = Get-Disk -Number $_.DiskNumber
        $disk = Get-PhysicalDisk | Where-Object { $_.FriendlyName -eq $d.FriendlyName } | Select-Object -First 1
    }
    if ($disk) {
        "$($_.DriveLetter):|$($disk.MediaType)"
    }
}
"#;

    if let Ok(out) = run_powershell(script) {
        let text = String::from_utf8_lossy(&out.stdout);
        for line in text.lines() {
            if let Some((letter, media)) = line.trim().split_once('|') {
                let upper_letter = letter.to_ascii_uppercase();
                match media.to_ascii_uppercase().as_str() {
                    "SSD" => {
                        map.insert(upper_letter, true);
                    }
                    "HDD" => {
                        map.insert(upper_letter, false);
                    }
                    _ => {}
                }
            }
        }
    }
    map
}

pub fn get_system_overview() -> SystemOverview {
    let mut sys = System::new_all();
    sys.refresh_cpu_usage();
    std::thread::sleep(std::time::Duration::from_millis(120));
    sys.refresh_cpu_usage();
    sys.refresh_memory();

    let cpu_name = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Processador desconhecido".to_string());
    let (cpu_is_modern, cpu_generation_hint) = analyze_cpu_generation(&cpu_name);

    let cpu_usage_percent = sys.global_cpu_usage();
    let ram_total = sys.total_memory();
    let ram_used = sys.used_memory();
    let ram_pct = if ram_total > 0 {
        (ram_used as f64 / ram_total as f64) * 100.0
    } else {
        0.0
    };

    let ssd_map = detect_drive_ssd_map();
    let disks_info = Disks::new_with_refreshed_list();
    let mut disks = Vec::new();
    for d in disks_info.list() {
        let mount = d.mount_point().to_string_lossy().to_string();
        let letter_key = mount.trim_end_matches('\\').to_ascii_uppercase();
        let total = d.total_space();
        let avail = d.available_space();
        let used = total.saturating_sub(avail);
        let free_pct = if total > 0 {
            (avail as f64 / total as f64) * 100.0
        } else {
            0.0
        };
        disks.push(DiskSummary {
            mount_point: mount,
            name: d.name().to_string_lossy().to_string(),
            file_system: d.file_system().to_string_lossy().to_string(),
            total_bytes: total,
            available_bytes: avail,
            used_bytes: used,
            free_percent: free_pct,
            is_ssd: ssd_map.get(&letter_key).copied(),
        });
    }

    SystemOverview {
        hostname: System::host_name().unwrap_or_else(|| "Windows PC".to_string()),
        os_version: System::long_os_version().unwrap_or_else(|| "Windows 10/11".to_string()),
        cpu_name,
        cpu_cores: sys.cpus().len(),
        cpu_usage_percent,
        cpu_generation_hint,
        cpu_is_modern,
        ram_total_bytes: ram_total,
        ram_used_bytes: ram_used,
        ram_usage_percent: ram_pct,
        is_admin: is_elevated(),
        disks,
        reclaimable_estimate_bytes: quick_reclaimable_estimate(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_modern_vs_old_cpus() {
        assert!(analyze_cpu_generation("13th Gen Intel(R) Core(TM) i7-13700H").0);
        assert!(analyze_cpu_generation("AMD Ryzen 7 5800X3D 8-Core Processor").0);
        assert!(!analyze_cpu_generation("Intel(R) Core(TM) i5-6200U CPU @ 2.30GHz").0);
        assert!(!analyze_cpu_generation("Intel(R) Celeron(R) N4020 CPU").0);
    }
}
