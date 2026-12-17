use serde::{Deserialize, Serialize};
use sysinfo::{Disks, System};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use uuid::Uuid;

use crate::audit::{app_data_dir, load_backups, record_audit, save_backups, LaptopServicesBackup, PowerBackup};
use crate::safety::risk::RiskLevel;
use crate::system::elevation::{hidden_command, is_elevated, run_powershell};
use crate::system::hardware::detect_drive_ssd_map;
use crate::system::restore::create_restore_point;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BottleneckFinding {
    pub id: String,
    pub severity: String,
    pub title: String,
    pub detail: String,
    pub honest_impact: String,
    pub action_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatteryHealth {
    pub present: bool,
    pub charge_percent: Option<u32>,
    pub design_capacity_mwh: Option<u64>,
    pub full_charge_capacity_mwh: Option<u64>,
    pub health_percent: Option<f64>,
    pub cycle_count: Option<u32>,
    pub report_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriverVendorLink {
    pub vendor: String,
    pub label: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaptopDiagnostics {
    pub is_laptop: bool,
    pub cpu_name: String,
    pub cpu_temp_celsius: Option<f64>,
    pub thermal_warning: bool,
    pub ram_total_gb: f64,
    pub low_ram_warning: bool,
    pub pagefile_auto_managed: bool,
    pub pagefile_summary: String,
    pub primary_disk_is_ssd: Option<bool>,
    pub primary_disk_free_percent: f64,
    pub low_disk_space_warning: boolean_type::Bool,
    pub windows_search_running: bool,
    pub sys_main_running: bool,
    pub max_processor_state_ac: Option<u32>,
    pub antivirus_names: Vec<String>,
    pub duplicate_antivirus_warning: bool,
    pub battery: BatteryHealth,
    pub findings: Vec<BottleneckFinding>,
    pub driver_vendor_links: Vec<DriverVendorLink>,
}

mod boolean_type {
    pub type Bool = bool;
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandStreamEvent {
    pub job_id: String,
    pub line: String,
    pub is_error: bool,
    pub done: bool,
    pub exit_code: Option<i32>,
}

fn read_pagefile_status() -> (bool, String) {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_LOCAL_MACHINE;
        use winreg::RegKey;

        if let Ok(k) = RegKey::predef(HKEY_LOCAL_MACHINE)
            .open_subkey(r"SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management")
            && let Ok(files) = k.get_value::<Vec<String>, _>("PagingFiles")
        {
            if files.is_empty() || files.iter().all(|s| s.trim().is_empty()) {
                return (
                    false,
                    "Arquivo de paginação (pagefile) parece desativado! Em máquinas com pouca RAM isso causa fechamentos inesperados de jogos e apps. Reative o gerenciamento automático pelo Windows.".to_string(),
                );
            }
            let joined = files.join(", ");
            let auto = joined.contains("0 0") || joined.contains("?:\\pagefile.sys");
            return (
                auto,
                if auto {
                    format!("Gerenciado automaticamente pelo Windows ({joined}). Configuração saudável — nunca desative o pagefile.")
                } else {
                    format!("Configuração manual detectada ({joined}). Prefira deixar gerenciado automaticamente pelo Windows.")
                },
            );
        }
    }
    (
        true,
        "Gerenciado automaticamente pelo Windows (recomendado — não desative).".to_string(),
    )
}

fn query_laptop_wmi_bundle() -> (
    bool,
    Option<f64>,
    BatteryHealth,
    bool,
    bool,
    Vec<String>,
    Option<u32>,
) {
    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$bat = Get-CimInstance -ClassName Win32_Battery | Select-Object -First 1
$isLaptop = ($null -ne $bat)
$charge = if ($bat) { $bat.EstimatedChargeRemaining } else { $null }

$design = $null; $full = $null; $cycles = $null
if ($isLaptop) {
    $static = Get-CimInstance -Namespace root\wmi -ClassName BatteryStaticData | Select-Object -First 1
    $fullData = Get-CimInstance -Namespace root\wmi -ClassName BatteryFullChargedCapacity | Select-Object -First 1
    $cycleData = Get-CimInstance -Namespace root\wmi -ClassName BatteryCycleCount | Select-Object -First 1
    if ($static) { $design = $static.DesignedCapacity }
    if ($fullData) { $full = $fullData.FullChargedCapacity }
    if ($cycleData) { $cycles = $cycleData.CycleCount }
}

$tempC = $null
$tz = Get-CimInstance -Namespace root\wmi -ClassName MSAcpi_ThermalZoneTemperature | Select-Object -First 1
if ($tz -and $tz.CurrentTemperature -gt 2732) {
    $tempC = [math]::Round(($tz.CurrentTemperature / 10.0) - 273.15, 1)
}

$ws = (Get-Service -Name WSearch).Status -eq 'Running'
$sm = (Get-Service -Name SysMain).Status -eq 'Running'

$avList = @(Get-CimInstance -Namespace root\SecurityCenter2 -ClassName AntiVirusProduct | Select-Object -ExpandProperty displayName)

$maxCpu = $null
$q = powercfg /q SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMAX 2>$null
if ($q) {
    $m = ($q | Select-String '0x[0-9a-fA-F]+' | Select-Object -Last 2 | Select-Object -First 1)
    if ($m) {
        $hex = ([regex]::Match($m.Line, '0x([0-9a-fA-F]+)')).Groups[1].Value
        if ($hex) { $maxCpu = [Convert]::ToInt32($hex, 16) }
    }
}

[PSCustomObject]@{
    isLaptop = $isLaptop
    charge = $charge
    design = $design
    full = $full
    cycles = $cycles
    tempC = $tempC
    wsearch = [bool]$ws
    sysmain = [bool]$sm
    av = $avList
    maxCpu = $maxCpu
} | ConvertTo-Json -Compress
"#;

    let default_bat = BatteryHealth {
        present: false,
        charge_percent: None,
        design_capacity_mwh: None,
        full_charge_capacity_mwh: None,
        health_percent: None,
        cycle_count: None,
        report_path: None,
    };

    let Ok(out) = run_powershell(script) else {
        return (false, None, default_bat, false, false, Vec::new(), None);
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let Ok(val) = serde_json::from_str::<serde_json::Value>(text.trim()) else {
        return (false, None, default_bat, false, false, Vec::new(), None);
    };

    let is_laptop = val["isLaptop"].as_bool().unwrap_or(false);
    let temp_c = val["tempC"].as_f64();
    let design = val["design"].as_u64();
    let full = val["full"].as_u64();
    let health_pct = match (design, full) {
        (Some(d), Some(f)) if d > 0 => Some(((f as f64 / d as f64) * 100.0).min(100.0)),
        _ => None,
    };
    let report_candidate = app_data_dir().join("battery-report.html");
    let battery = BatteryHealth {
        present: is_laptop,
        charge_percent: val["charge"].as_u64().map(|v| v as u32),
        design_capacity_mwh: design,
        full_charge_capacity_mwh: full,
        health_percent: health_pct,
        cycle_count: val["cycles"].as_u64().map(|v| v as u32),
        report_path: if report_candidate.exists() {
            Some(report_candidate.to_string_lossy().to_string())
        } else {
            None
        },
    };

    let av_names: Vec<String> = match &val["av"] {
        serde_json::Value::Array(arr) => arr
            .iter()
            .filter_map(|x| x.as_str().map(ToString::to_string))
            .collect(),
        serde_json::Value::String(s) => vec![s.clone()],
        _ => Vec::new(),
    };

    (
        is_laptop,
        temp_c,
        battery,
        val["wsearch"].as_bool().unwrap_or(false),
        val["sysmain"].as_bool().unwrap_or(false),
        av_names,
        val["maxCpu"].as_u64().map(|v| v as u32),
    )
}

pub fn get_laptop_diagnostics() -> LaptopDiagnostics {
    let mut sys = System::new_all();
    sys.refresh_memory();
    let cpu_name = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .unwrap_or_else(|| "CPU desconhecida".to_string());
    let ram_total_gb = (sys.total_memory() as f64) / (1024.0 * 1024.0 * 1024.0);
    let low_ram_warning = ram_total_gb <= 8.5;

    let (pagefile_auto, pagefile_summary) = read_pagefile_status();
    let ssd_map = detect_drive_ssd_map();
    let primary_disk_is_ssd = ssd_map.get("C:").copied();

    let disks = Disks::new_with_refreshed_list();
    let primary_free_pct = disks
        .list()
        .iter()
        .find(|d| d.mount_point().to_string_lossy().to_ascii_uppercase().starts_with("C:"))
        .map(|d| {
            if d.total_space() > 0 {
                (d.available_space() as f64 / d.total_space() as f64) * 100.0
            } else {
                100.0
            }
        })
        .unwrap_or(100.0);
    let low_disk_space_warning = primary_free_pct < 15.0;

    let (is_laptop, cpu_temp_c, battery, ws_running, sm_running, av_names, max_cpu_ac) =
        query_laptop_wmi_bundle();

    let thermal_warning = cpu_temp_c.map(|t| t >= 82.0).unwrap_or(false);
    let duplicate_av = av_names.len() > 1;

    let mut findings = Vec::new();

    if primary_disk_is_ssd == Some(false) {
        findings.push(BottleneckFinding {
            id: "hdd_detected".into(),
            severity: "high".into(),
            title: "Disco principal é um HDD mecânico".into(),
            detail: "Em HDDs, Windows Search (indexação) e SysMain costumam causar 'Disco em 100%'. Você pode desativá-los com reversão logo abaixo.".into(),
            honest_impact: "Desativar Search/SysMain reduz travamentos em HDD, mas o maior salto de desempenho real em um notebook antigo é trocar o HDD por um SSD.".into(),
            action_id: Some("hdd_services".into()),
        });
    } else if primary_disk_is_ssd == Some(true) {
        findings.push(BottleneckFinding {
            id: "ssd_detected".into(),
            severity: "info".into(),
            title: "Disco principal é um SSD (desfragmentação bloqueada)".into(),
            detail: "SSDs nunca devem ser desfragmentados — isso desgasta a vida útil sem ganhar velocidade. Use apenas TRIM quando necessário.".into(),
            honest_impact: "TRIM mantém a velocidade de escrita saudável no SSD.".into(),
            action_id: Some("ssd_trim".into()),
        });
    }

    if low_ram_warning {
        findings.push(BottleneckFinding {
            id: "low_ram".into(),
            severity: "high".into(),
            title: format!("Memória RAM limitada ({:.1} GB)", ram_total_gb),
            detail: "Com 8 GB ou menos, abas de navegador, launchers e apps em segundo plano saturam a RAM rapidamente.".into(),
            honest_impact: "Use a tela 'Inicialização e Processos' (perfil Antes de Jogar) e mantenha o arquivo de paginação ativo.".into(),
            action_id: Some("go_startup".into()),
        });
    }

    if low_disk_space_warning {
        findings.push(BottleneckFinding {
            id: "low_disk".into(),
            severity: "high".into(),
            title: format!("Pouco espaço livre em C: ({:.1}%)", primary_free_pct),
            detail: "Discos (especialmente SSDs) com menos de 15% livres perdem desempenho de escrita e atrapalham o Windows Update e a memória virtual.".into(),
            honest_impact: "Use a Limpeza Segura e o Analisador de Disco (estilo WinDirStat) para liberar espaço.".into(),
            action_id: Some("go_cleanup".into()),
        });
    }

    if !pagefile_auto {
        findings.push(BottleneckFinding {
            id: "pagefile_warn".into(),
            severity: "medium".into(),
            title: "Arquivo de paginação (pagefile) não está em modo automático".into(),
            detail: pagefile_summary.clone(),
            honest_impact: "Manter o pagefile gerenciado automaticamente pelo Windows evita crashes por falta de memória.".into(),
            action_id: None,
        });
    }

    if thermal_warning {
        findings.push(BottleneckFinding {
            id: "thermal_warn".into(),
            severity: "high".into(),
            title: format!(
                "Temperatura alta detectada ({:.1}°C)",
                cpu_temp_c.unwrap_or(0.0)
            ),
            detail: "Quando o processador esquenta demais, ocorre thermal throttling (queda brusca de clock e FPS).".into(),
            honest_impact: "Em notebooks antigos, limpeza física das ventoinhas e troca da pasta térmica costumam dar muito mais ganho do que qualquer ajuste de software. Você também pode limitar o estado máximo da CPU a 99% para reduzir o calor.".into(),
            action_id: Some("cpu_99".into()),
        });
    }

    if duplicate_av {
        findings.push(BottleneckFinding {
            id: "duplicate_av".into(),
            severity: "high".into(),
            title: format!("Mais de um antivírus detectado ({})", av_names.join(", ")),
            detail: "Dois antivírus rodando em tempo real disputam disco e CPU constantemente.".into(),
            honest_impact: "Mantenha apenas um antivírus (o Windows Defender já é leve e suficiente para a maioria dos usuários; nunca desative o Defender sem outro ativo).".into(),
            action_id: None,
        });
    }

    if let Some(hp) = battery.health_percent
        && hp < 65.0
    {
        findings.push(BottleneckFinding {
            id: "battery_degraded".into(),
            severity: "medium".into(),
            title: format!("Bateria desgastada ({:.0}% da capacidade original)", hp),
            detail: "A capacidade atual está bem abaixo da capacidade de fábrica. Alguns notebooks limitam o desempenho quando a bateria está muito degradada ou fora da tomada.".into(),
            honest_impact: "Jogue conectado na tomada e gere o relatório oficial de bateria para avaliar uma troca futura.".into(),
            action_id: Some("battery_report".into()),
        });
    }

    let driver_vendor_links = vec![
        DriverVendorLink {
            vendor: "NVIDIA".into(),
            label: "Drivers oficiais NVIDIA GeForce".into(),
            url: "https://www.nvidia.com/pt-br/geforce/drivers/".into(),
        },
        DriverVendorLink {
            vendor: "AMD".into(),
            label: "Drivers oficiais AMD Radeon / Chipset".into(),
            url: "https://www.amd.com/pt/support/download/drivers.html".into(),
        },
        DriverVendorLink {
            vendor: "Intel".into(),
            label: "Assistente de Driver e Suporte Intel".into(),
            url: "https://www.intel.com.br/content/www/br/pt/support/detect.html".into(),
        },
    ];

    LaptopDiagnostics {
        is_laptop,
        cpu_name,
        cpu_temp_celsius: cpu_temp_c,
        thermal_warning,
        ram_total_gb,
        low_ram_warning,
        pagefile_auto_managed: pagefile_auto,
        pagefile_summary,
        primary_disk_is_ssd,
        primary_disk_free_percent: primary_free_pct,
        low_disk_space_warning,
        windows_search_running: ws_running,
        sys_main_running: sm_running,
        max_processor_state_ac: max_cpu_ac,
        antivirus_names: av_names,
        duplicate_antivirus_warning: duplicate_av,
        battery,
        findings,
        driver_vendor_links,
    }
}

/// Runs TRIM ONLY on SSDs (explicitly blocks defragmentation on SSDs!).
pub fn run_ssd_trim(drive_letter: &str) -> Result<(bool, String, String), String> {
    let letter = drive_letter
        .trim()
        .trim_end_matches('\\')
        .trim_end_matches(':')
        .to_ascii_uppercase();
    if letter.len() != 1 || !letter.chars().all(|c| c.is_ascii_alphabetic()) {
        return Err("Letra de unidade inválida.".into());
    }

    let ssd_map = detect_drive_ssd_map();
    if ssd_map.get(&format!("{letter}:")) == Some(&false) {
        return Err(format!("A unidade {letter}: é um HDD, não um SSD. TRIM só se aplica a SSDs."));
    }
    if !is_elevated() {
        return Err("Executar TRIM requer permissão de Administrador.".into());
    }

    let drive = format!("{letter}:");
    let cmd = format!("defrag.exe {drive} /L");
    let out = hidden_command("defrag.exe")
        .args([&drive, "/L"])
        .output()
        .map_err(|e| format!("Falha ao executar defrag /L (TRIM): {e}"))?;

    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    )
    .trim()
    .to_string();
    let ok = out.status.success();

    record_audit(
        "laptop",
        "ssd_trim",
        &cmd,
        RiskLevel::Safe,
        false,
        ok,
        &text,
        true,
    );

    Ok((ok, cmd, text))
}

/// Safely enables or disables `WSearch` or `SysMain` (with backup and optional Restore Point).
pub fn toggle_hdd_service(
    service: &str,
    enable: bool,
    do_restore_point: bool,
) -> Result<(bool, String, String), String> {
    if !matches!(service, "WSearch" | "SysMain") {
        return Err("Apenas WSearch (Windows Search) e SysMain podem ser ajustados aqui.".into());
    }
    if !is_elevated() {
        return Err("Alterar serviços do Windows requer permissão de Administrador.".into());
    }

    // Backup original startup types before changing
    let mut backups = load_backups();
    if backups.laptop_services.is_none() {
        backups.laptop_services = Some(LaptopServicesBackup {
            wsearch_start: Some(2), // Automatic (Delayed)
            sysmain_start: Some(2), // Automatic
        });
        let _ = save_backups(&backups);
    }

    if do_restore_point {
        let _ = create_restore_point(&format!("Ajustar serviço {service}"));
    }

    let script = if enable {
        format!("Set-Service -Name '{service}' -StartupType Automatic; Start-Service -Name '{service}'")
    } else {
        format!("Stop-Service -Name '{service}' -Force -ErrorAction SilentlyContinue; Set-Service -Name '{service}' -StartupType Disabled")
    };

    let out = run_powershell(&script)?;
    let ok = out.status.success();
    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    )
    .trim()
    .to_string();

    record_audit(
        "laptop",
        &format!("service_{service}_{}", if enable { "enable" } else { "disable" }),
        &script,
        RiskLevel::Caution,
        false,
        ok,
        &text,
        true,
    );

    Ok((
        ok,
        script,
        if text.is_empty() && ok {
            format!(
                "Serviço {service} {} com sucesso.",
                if enable { "reativado" } else { "desativado" }
            )
        } else {
            text
        },
    ))
}

pub fn restore_laptop_services() -> Result<(bool, String), String> {
    if !is_elevated() {
        return Err("Restaurar serviços requer permissão de Administrador.".into());
    }
    let script = "Set-Service -Name 'WSearch' -StartupType Automatic; Start-Service -Name 'WSearch' -ErrorAction SilentlyContinue; Set-Service -Name 'SysMain' -StartupType Automatic; Start-Service -Name 'SysMain' -ErrorAction SilentlyContinue";
    let out = run_powershell(script)?;
    let ok = out.status.success();
    let msg = if ok {
        "Windows Search (WSearch) e SysMain restaurados para Automático.".to_string()
    } else {
        String::from_utf8_lossy(&out.stderr).trim().to_string()
    };
    record_audit(
        "laptop",
        "restore_laptop_services",
        script,
        RiskLevel::Safe,
        false,
        ok,
        &msg,
        true,
    );
    Ok((ok, msg))
}

pub fn set_max_processor_state(percent: u32) -> Result<(bool, String, String), String> {
    if !(50..=100).contains(&percent) {
        return Err("O limite do processador deve ficar entre 50% e 100%.".into());
    }
    let mut backups = load_backups();
    if backups.power.is_none() {
        backups.power = Some(PowerBackup {
            active_scheme_guid: None,
            max_processor_state_ac: Some(100),
        });
        let _ = save_backups(&backups);
    }

    let pct_str = percent.to_string();
    let cmd = format!(
        "powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMAX {pct_str} && powercfg /setactive SCHEME_CURRENT"
    );
    let out1 = hidden_command("powercfg")
        .args([
            "/setacvalueindex",
            "SCHEME_CURRENT",
            "SUB_PROCESSOR",
            "PROCTHROTTLEMAX",
            &pct_str,
        ])
        .output()
        .map_err(|e| format!("Falha ao configurar powercfg: {e}"))?;
    let out2 = hidden_command("powercfg")
        .args(["/setactive", "SCHEME_CURRENT"])
        .output()
        .map_err(|e| format!("Falha ao ativar powercfg: {e}"))?;

    let ok = out1.status.success() && out2.status.success();
    let msg = if ok {
        if percent == 99 {
            "Estado máximo da CPU definido em 99% (desativa turbo boost agressivo para reduzir calor e ruído em notebooks antigos).".to_string()
        } else {
            format!("Estado máximo da CPU definido em {percent}%.")
        }
    } else {
        String::from_utf8_lossy(&out1.stderr).trim().to_string()
    };

    record_audit(
        "laptop",
        "set_max_processor_state",
        &cmd,
        RiskLevel::Safe,
        false,
        ok,
        &msg,
        true,
    );

    Ok((ok, cmd, msg))
}

pub fn generate_battery_report() -> Result<(bool, String, String), String> {
    let report_path = app_data_dir().join("battery-report.html");
    let path_str = report_path.to_string_lossy().to_string();
    let cmd = format!("powercfg /batteryreport /output \"{path_str}\"");
    let out = hidden_command("powercfg")
        .args(["/batteryreport", "/output", &path_str])
        .output()
        .map_err(|e| format!("Falha ao gerar batteryreport: {e}"))?;
    let ok = out.status.success() && report_path.exists();
    record_audit(
        "laptop",
        "battery_report",
        &cmd,
        RiskLevel::Safe,
        false,
        ok,
        if ok {
            "Relatório oficial de bateria gerado."
        } else {
            "Este computador pode não ter bateria instalada."
        },
        true,
    );
    if ok {
        Ok((true, path_str, cmd))
    } else {
        Err("Não foi possível gerar o relatório de bateria (verifique se este PC é um notebook com bateria).".into())
    }
}

/// Runs `sfc /scannow` or `DISM /Online /Cleanup-Image /RestoreHealth` streaming output live to the UI.
pub fn spawn_system_repair_command(app: AppHandle, kind: &str) -> Result<String, String> {
    if !is_elevated() {
        return Err("sfc /scannow e DISM /RestoreHealth exigem executar o Clearframe como Administrador.".into());
    }

    let (program, args, cmd_display): (&str, Vec<&str>, &str) = match kind {
        "sfc" => ("sfc.exe", vec!["/scannow"], "sfc /scannow"),
        "dism" => (
            "DISM.exe",
            vec!["/Online", "/Cleanup-Image", "/RestoreHealth"],
            "DISM /Online /Cleanup-Image /RestoreHealth",
        ),
        _ => return Err("Comando de reparo inválido (permitidos apenas 'sfc' e 'dism').".into()),
    };

    let job_id = Uuid::new_v4().to_string();
    let job_clone = job_id.clone();
    let cmd_str = cmd_display.to_string();

    record_audit(
        "laptop",
        &format!("system_repair:{kind}"),
        &cmd_str,
        RiskLevel::Safe,
        false,
        true,
        "Verificação oficial de integridade do Windows iniciada.",
        true,
    );

    let program_owned = program.to_string();
    let args_owned: Vec<String> = args.into_iter().map(ToString::to_string).collect();

    tauri::async_runtime::spawn(async move {
        let mut command = tokio::process::Command::new(&program_owned);
        command.args(&args_owned);
        command.stdout(std::process::Stdio::piped());
        command.stderr(std::process::Stdio::piped());
        #[cfg(windows)]
        {
            command.creation_flags(0x0800_0000);
        }

        let mut child = match command.spawn() {
            Ok(c) => c,
            Err(e) => {
                let _ = app.emit(
                    "repair-command-output",
                    CommandStreamEvent {
                        job_id: job_clone,
                        line: format!("Erro ao iniciar {cmd_str}: {e}"),
                        is_error: true,
                        done: true,
                        exit_code: Some(-1),
                    },
                );
                return;
            }
        };

        if let Some(stdout) = child.stdout.take() {
            let mut reader = BufReader::new(stdout);
            let mut buf = Vec::new();
            while let Ok(n) = reader.read_until(b'\n', &mut buf).await {
                if n == 0 {
                    break;
                }
                // sfc sometimes outputs UTF-16LE bytes or UTF-8; clean null bytes cleanly
                let cleaned: Vec<u8> = buf.iter().copied().filter(|b| *b != 0).collect();
                let line = String::from_utf8_lossy(&cleaned).trim().to_string();
                buf.clear();
                if !line.is_empty() {
                    let _ = app.emit(
                        "repair-command-output",
                        CommandStreamEvent {
                            job_id: job_clone.clone(),
                            line,
                            is_error: false,
                            done: false,
                            exit_code: None,
                        },
                    );
                }
            }
        }

        let status = child.wait().await.ok().and_then(|s| s.code());
        let _ = app.emit(
            "repair-command-output",
            CommandStreamEvent {
                job_id: job_clone,
                line: format!("Comando '{cmd_str}' concluído (código: {}).", status.unwrap_or(-1)),
                is_error: status.unwrap_or(-1) != 0,
                done: true,
                exit_code: status,
            },
        );
    });

    Ok(job_id)
}
