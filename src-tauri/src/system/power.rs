use serde::{Deserialize, Serialize};
use sysinfo::System;

use crate::audit::{load_backups, record_audit, save_backups, PowerBackup};
use crate::safety::risk::RiskLevel;
use crate::system::elevation::hidden_command;
use crate::system::hardware::analyze_cpu_generation;
use crate::system::restore::create_restore_point;

pub const BALANCED_GUID: &str = "381b4222-f694-41f0-9685-ff5bb260df2e";
pub const HIGH_PERF_GUID: &str = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";
pub const ULTIMATE_PERF_GUID: &str = "e9a42b02-d5df-448d-aa00-03f14749eb61";
pub const POWER_SAVER_GUID: &str = "a1841308-3541-4fab-bc81-f71556f20b4a";

pub const HIGH_PERFORMANCE_WARNING: &str = "O clock do processador fica alto o tempo todo. Isso aumenta a temperatura e o consumo de energia (e, em notebooks, reduz a bateria). Use apenas se o seu processador for mais antigo e tiver dificuldade para subir o clock durante os jogos. Em processadores modernos, o plano Equilibrado costuma entregar o mesmo desempenho com menos calor.";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerPlanInfo {
    pub guid: String,
    pub name: String,
    pub kind: String,
    pub active: bool,
    pub recommended: bool,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamingSettingsStatus {
    pub game_mode_enabled: bool,
    pub hags_enabled: bool,
    pub hags_supported: bool,
    pub game_mode_explanation: String,
    pub hags_explanation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerAndGamingState {
    pub plans: Vec<PowerPlanInfo>,
    pub cpu_name: String,
    pub cpu_is_modern: bool,
    pub cpu_recommendation: String,
    pub high_performance_warning: String,
    pub gaming: GamingSettingsStatus,
    pub has_backup: bool,
}

pub fn parse_powercfg_list() -> Vec<PowerPlanInfo> {
    let mut plans = Vec::new();
    let Ok(out) = hidden_command("powercfg").arg("/list").output() else {
        return plans;
    };
    let text = String::from_utf8_lossy(&out.stdout);

    for line in text.lines() {
        let Some(colon_idx) = line.find(':') else {
            continue;
        };
        let rest = line[colon_idx + 1..].trim();
        let Some(guid) = rest.split_whitespace().next() else {
            continue;
        };
        if guid.len() != 36 || guid.matches('-').count() != 4 {
            continue;
        }
        let active = line.trim_end().ends_with('*');
        let name = if let (Some(l), Some(r)) = (rest.find('('), rest.rfind(')')) {
            if r > l {
                rest[l + 1..r].to_string()
            } else {
                guid.to_string()
            }
        } else {
            guid.to_string()
        };

        let low_guid = guid.to_ascii_lowercase();
        let low_name = name.to_ascii_lowercase();
        let (kind, recommended, warning) = if low_guid == BALANCED_GUID || low_name.contains("equilibrado") || low_name.contains("balanced") {
            ("balanced", true, None)
        } else if low_guid == HIGH_PERF_GUID || low_name.contains("alto desempenho") || low_name.contains("high performance") {
            ("high_performance", false, Some(HIGH_PERFORMANCE_WARNING.to_string()))
        } else if low_guid == ULTIMATE_PERF_GUID || low_name.contains("desempenho máximo") || low_name.contains("ultimate") {
            ("ultimate_performance", false, Some(HIGH_PERFORMANCE_WARNING.to_string()))
        } else if low_guid == POWER_SAVER_GUID || low_name.contains("economia") || low_name.contains("power saver") {
            ("power_saver", false, None)
        } else {
            ("other", false, None)
        };

        plans.push(PowerPlanInfo {
            guid: low_guid,
            name,
            kind: kind.to_string(),
            active,
            recommended,
            warning,
        });
    }

    plans
}

fn read_gaming_settings() -> GamingSettingsStatus {
    let mut game_mode_enabled = true; // Windows 10/11 default is enabled unless explicitly set to 0
    let mut hags_enabled = false;
    let mut hags_supported = false;

    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        use winreg::RegKey;

        if let Ok(gb) = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(r"Software\Microsoft\GameBar")
        {
            if let Ok(val) = gb.get_value::<u32, _>("AutoGameModeEnabled") {
                game_mode_enabled = val != 0;
            } else if let Ok(val) = gb.get_value::<u32, _>("AllowAutoGameMode") {
                game_mode_enabled = val != 0;
            }
        }

        if let Ok(gd) = RegKey::predef(HKEY_LOCAL_MACHINE)
            .open_subkey(r"SYSTEM\CurrentControlSet\Control\GraphicsDrivers")
            && let Ok(val) = gd.get_value::<u32, _>("HwSchMode")
        {
            hags_supported = true;
            hags_enabled = val == 2;
        }
    }

    GamingSettingsStatus {
        game_mode_enabled,
        hags_enabled,
        hags_supported,
        game_mode_explanation: "O Modo de Jogo do Windows reduz notificações e impede reinicializações do Windows Update durante jogos. Geralmente é seguro deixar ligado; não cria FPS mágico, mas melhora a estabilidade de quadros (frame time).".to_string(),
        hags_explanation: "O HAGS (Agendamento de GPU acelerado por hardware) move parte do gerenciamento de fila da GPU do processador para a própria placa de vídeo. É exigido para recursos como DLSS Frame Generation (RTX 40/50), mas em alguns jogos ou capturas com OBS o resultado pode ser neutro ou ligeiramente inferior — teste nos seus jogos.".to_string(),
    }
}

pub fn get_power_and_gaming_state() -> PowerAndGamingState {
    let mut sys = System::new();
    sys.refresh_cpu_list(sysinfo::CpuRefreshKind::nothing());
    let cpu_name = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Processador desconhecido".to_string());
    let (cpu_is_modern, cpu_recommendation) = analyze_cpu_generation(&cpu_name);

    let plans = parse_powercfg_list();
    let backups = load_backups();

    PowerAndGamingState {
        plans,
        cpu_name,
        cpu_is_modern,
        cpu_recommendation,
        high_performance_warning: HIGH_PERFORMANCE_WARNING.to_string(),
        gaming: read_gaming_settings(),
        has_backup: backups.power.is_some(),
    }
}

fn is_valid_guid(guid: &str) -> bool {
    guid.len() == 36
        && guid
            .chars()
            .all(|c| c.is_ascii_hexdigit() || c == '-')
        && guid.matches('-').count() == 4
}

pub fn set_power_plan(
    guid: &str,
    do_restore_point: bool,
) -> Result<(bool, String, String), String> {
    let clean_guid = guid.trim().to_ascii_lowercase();
    if !is_valid_guid(&clean_guid) {
        return Err("GUID de plano de energia inválido.".into());
    }

    // Verify GUID exists on this machine
    let plans = parse_powercfg_list();
    if !plans.iter().any(|p| p.guid == clean_guid) {
        return Err("Plano de energia não encontrado nesta máquina.".into());
    }

    // Save original scheme backup before first change
    let mut backups = load_backups();
    if backups.power.is_none()
        && let Some(active) = plans.iter().find(|p| p.active)
    {
        backups.power = Some(PowerBackup {
            active_scheme_guid: Some(active.guid.clone()),
            max_processor_state_ac: None,
        });
        let _ = save_backups(&backups);
    }

    if do_restore_point {
        let _ = create_restore_point("Alterar plano de energia");
    }

    let cmd = format!("powercfg /setactive {clean_guid}");
    let out = hidden_command("powercfg")
        .args(["/setactive", &clean_guid])
        .output()
        .map_err(|e| format!("Falha ao executar powercfg: {e}"))?;

    let ok = out.status.success();
    let msg = if ok {
        "Plano de energia aplicado com sucesso.".to_string()
    } else {
        format!(
            "Falha ao trocar plano: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        )
    };

    record_audit(
        "power",
        "set_power_plan",
        &cmd,
        RiskLevel::Safe,
        false,
        ok,
        &msg,
        true,
    );

    Ok((ok, cmd, msg))
}

pub fn restore_power_defaults() -> Result<(bool, String, String), String> {
    let backups = load_backups();
    let target_guid = backups
        .power
        .as_ref()
        .and_then(|b| b.active_scheme_guid.clone())
        .unwrap_or_else(|| BALANCED_GUID.to_string());

    // Restore max processor state to 100% as well
    let _ = hidden_command("powercfg")
        .args([
            "/setacvalueindex",
            "SCHEME_CURRENT",
            "SUB_PROCESSOR",
            "PROCTHROTTLEMAX",
            "100",
        ])
        .output();

    let cmd = format!("powercfg /setactive {target_guid} && powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMAX 100");
    let out = hidden_command("powercfg")
        .args(["/setactive", &target_guid])
        .output()
        .map_err(|e| format!("Falha ao restaurar powercfg: {e}"))?;

    let ok = out.status.success();
    let msg = if ok {
        "Plano de energia e limite de CPU restaurados para o padrão.".to_string()
    } else {
        String::from_utf8_lossy(&out.stderr).trim().to_string()
    };

    record_audit(
        "power",
        "restore_power_defaults",
        &cmd,
        RiskLevel::Safe,
        false,
        ok,
        &msg,
        true,
    );

    Ok((ok, cmd, msg))
}
