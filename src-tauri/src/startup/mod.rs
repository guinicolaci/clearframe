use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::PathBuf;
use sysinfo::{ProcessesToUpdate, System};
use uuid::Uuid;

use crate::audit::record_audit;
use crate::safety::denylist::is_protected_process_or_service;
use crate::safety::plan::PlanStore;
use crate::safety::risk::RiskLevel;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StartupSource {
    RegistryUser,
    RegistryMachine,
    StartupFolder,
    ScheduledTask,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StartupImpact {
    High,
    Medium,
    Low,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupItem {
    pub id: String,
    pub name: String,
    pub command: String,
    pub source: StartupSource,
    pub enabled: bool,
    pub impact: StartupImpact,
    pub risk: RiskLevel,
    pub category: String,
    pub explanation: String,
    pub consequence: String,
    pub is_anti_cheat: bool,
    pub requires_admin: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessItem {
    pub pid: u32,
    pub name: String,
    pub exe_path: String,
    pub source_label: String,
    pub is_windows_component: bool,
    pub memory_bytes: u64,
    pub cpu_percent: f32,
    pub category: String,
    pub risk: RiskLevel,
    pub can_close_in_game_mode: bool,
    pub is_anti_cheat: bool,
    pub explanation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledProgram {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub estimated_size_bytes: u64,
    pub install_date: String,
    pub uninstall_string: String,
    pub risk: RiskLevel,
    pub explanation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BeforeGamePlan {
    pub plan_id: String,
    pub created_at: String,
    pub expires_at: String,
    pub processes: Vec<ProcessItem>,
    pub estimated_ram_bytes: u64,
}

fn classify_startup(name: &str, cmd: &str) -> (StartupImpact, RiskLevel, String, String, String, bool) {
    let low = format!("{} {}", name.to_ascii_lowercase(), cmd.to_ascii_lowercase());

    if low.contains("vanguard")
        || low.contains("vgtray")
        || low.contains("easyanticheat")
        || low.contains("battleye")
        || low.contains("faceit")
    {
        return (
            StartupImpact::Low,
            RiskLevel::Critical,
            "Anti-Cheat".into(),
            "Componente de anti-cheat necessário para abrir jogos protegidos (Valorant, LoL, etc.).".into(),
            "Desativar impede os jogos protegidos de iniciarem até reiniciar o PC. Protegido pelo Clearframe.".into(),
            true,
        );
    }

    if low.contains("securityhealth") || low.contains("defender") || low.contains("realtek") || low.contains("audio") {
        return (
            StartupImpact::Low,
            RiskLevel::Critical,
            "Sistema / Driver".into(),
            "Serviço de segurança ou driver essencial de áudio/hardware.".into(),
            "Manter ativo garante som e segurança funcionando corretamente.".into(),
            false,
        );
    }

    if low.contains("steam") || low.contains("epic") || low.contains("riot") || low.contains("battle.net") || low.contains("ea") || low.contains("ubisoft") {
        return (
            StartupImpact::High,
            RiskLevel::Safe,
            "Launcher de jogos".into(),
            "Inicia o launcher junto com o Windows e consome RAM em segundo plano.".into(),
            "Desativar acelera o boot. Você ainda poderá abrir o launcher manualmente quando for jogar.".into(),
            false,
        );
    }

    if low.contains("discord") || low.contains("spotify") || low.contains("teams") || low.contains("skype") || low.contains("telegram") {
        return (
            StartupImpact::High,
            RiskLevel::Safe,
            "Comunicação / Mídia".into(),
            "Aplicativo de conversa ou música iniciado automaticamente com o sistema.".into(),
            "Desativar reduz uso de RAM no boot; abra manualmente quando quiser usar.".into(),
            false,
        );
    }

    if low.contains("icue") || low.contains("ghub") || low.contains("lghub") || low.contains("razer") || low.contains("armoury") || low.contains("synapse") || low.contains("steelseries") {
        return (
            StartupImpact::High,
            RiskLevel::Caution,
            "Periféricos / RGB".into(),
            "Software de controle de DPI, macros e iluminação RGB de periféricos.".into(),
            "Desativar economiza RAM/CPU, mas macros via software ou perfis RGB podem depender dele aberto.".into(),
            false,
        );
    }

    if low.contains("onedrive") || low.contains("adobe") || low.contains("update") || low.contains("edge") || low.contains("chrome") {
        return (
            StartupImpact::Medium,
            RiskLevel::Safe,
            "Updater / Nuvem".into(),
            "Atualizador ou sincronizador em segundo plano.".into(),
            "Desativar libera RAM; no caso do OneDrive, arquivos na nuvem só sincronizam quando você abrir o app.".into(),
            false,
        );
    }

    (
        StartupImpact::Medium,
        RiskLevel::Caution,
        "Aplicativo".into(),
        "Programa configurado para iniciar automaticamente com o Windows.".into(),
        "Desativar no Startup não desinstala o programa — você continua podendo abri-lo normalmente.".into(),
        false,
    )
}

#[cfg(windows)]
fn is_startup_approved(hive: winreg::HKEY, subkey: &str, name: &str) -> bool {
    use winreg::RegKey;
    let Ok(key) = RegKey::predef(hive).open_subkey(subkey) else {
        return true;
    };
    let Ok(val) = key.get_raw_value(name) else {
        return true;
    };
    // First byte 0x02 or 0x06 = enabled; 0x03 or 0x07 = disabled
    val.bytes.first().map(|b| (*b & 1) == 0).unwrap_or(true)
}

pub fn list_startup_items() -> Vec<StartupItem> {
    let mut items = Vec::new();

    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        use winreg::RegKey;

        let sources = [
            (
                HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Run",
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run",
                StartupSource::RegistryUser,
                "hkcu",
                false,
            ),
            (
                HKEY_LOCAL_MACHINE,
                r"Software\Microsoft\Windows\CurrentVersion\Run",
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run",
                StartupSource::RegistryMachine,
                "hklm",
                true,
            ),
        ];

        for (hive, run_path, approved_path, source, prefix, req_admin) in sources {
            if let Ok(key) = RegKey::predef(hive).open_subkey(run_path) {
                for entry in key.enum_values().flatten() {
                    let (name, val) = entry;
                    let cmd = val.to_string();
                    let enabled = is_startup_approved(hive, approved_path, &name);
                    let (impact, risk, category, explanation, consequence, is_ac) =
                        classify_startup(&name, &cmd);
                    items.push(StartupItem {
                        id: format!("{prefix}::{name}"),
                        name,
                        command: cmd,
                        source: source.clone(),
                        enabled,
                        impact,
                        risk,
                        category,
                        explanation,
                        consequence,
                        is_anti_cheat: is_ac,
                        requires_admin: req_admin,
                    });
                }
            }
        }

        // User Startup folder
        if let Some(roaming) = std::env::var_os("APPDATA").map(PathBuf::from) {
            let startup_dir = roaming
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs")
                .join("Startup");
            if let Ok(entries) = std::fs::read_dir(&startup_dir) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.eq_ignore_ascii_case("desktop.ini") {
                        continue;
                    }
                    let cmd = entry.path().to_string_lossy().to_string();
                    let enabled = is_startup_approved(
                        HKEY_CURRENT_USER,
                        r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder",
                        &name,
                    );
                    let (impact, risk, category, explanation, consequence, is_ac) =
                        classify_startup(&name, &cmd);
                    items.push(StartupItem {
                        id: format!("folder::{name}"),
                        name,
                        command: cmd,
                        source: StartupSource::StartupFolder,
                        enabled,
                        impact,
                        risk,
                        category,
                        explanation,
                        consequence,
                        is_anti_cheat: is_ac,
                        requires_admin: false,
                    });
                }
            }
        }
    }

    items.sort_by_key(|a| a.name.to_lowercase());
    items
}

pub fn toggle_startup_item(id: &str, enable: bool) -> Result<(bool, String, String), String> {
    let Some((prefix, name)) = id.split_once("::") else {
        return Err("ID de item de inicialização inválido.".into());
    };
    if is_protected_process_or_service(name) {
        return Err("Item protegido (anti-cheat ou componente essencial do sistema).".into());
    }

    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, REG_BINARY};
        use winreg::{RegKey, RegValue};

        let (hive, approved_subkey, hive_label) = match prefix {
            "hkcu" => (
                HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run",
                "HKCU",
            ),
            "hklm" => (
                HKEY_LOCAL_MACHINE,
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run",
                "HKLM",
            ),
            "folder" => (
                HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder",
                "HKCU",
            ),
            _ => return Err("Origem de startup desconhecida.".into()),
        };

        let (key, _) = RegKey::predef(hive)
            .create_subkey(approved_subkey)
            .map_err(|e| {
                format!("Sem permissão para alterar {hive_label}\\{approved_subkey} (pode exigir Administrador): {e}")
            })?;

        // Official Windows StartupApproved binary format (12 bytes): 0x02 = enabled, 0x03 = disabled
        let bytes = if enable {
            vec![0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
        } else {
            vec![0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
        };

        key.set_raw_value(
            name,
            &RegValue {
                bytes,
                vtype: REG_BINARY,
            },
        )
        .map_err(|e| format!("Falha ao gravar StartupApproved: {e}"))?;

        let cmd = format!(
            "RegSetValue({hive_label}\\{approved_subkey}\\{name} = {})",
            if enable { "ENABLED" } else { "DISABLED" }
        );
        let msg = if enable {
            format!("'{name}' reativado na inicialização.")
        } else {
            format!("'{name}' desativado na inicialização (reversível a qualquer momento).")
        };

        record_audit(
            "startup",
            if enable { "enable_startup" } else { "disable_startup" },
            &cmd,
            RiskLevel::Safe,
            false,
            true,
            &msg,
            true,
        );

        Ok((true, msg, cmd))
    }

    #[cfg(not(windows))]
    {
        let _ = (prefix, name, enable);
        Err("Disponível apenas no Windows.".into())
    }
}

fn classify_process(
    name: &str,
    exe_path: &str,
) -> (
    &'static str,
    &'static str,
    bool,
    RiskLevel,
    bool,
    bool,
    &'static str,
) {
    let l = name.to_ascii_lowercase();
    let p = exe_path.to_ascii_lowercase().replace('/', "\\");

    if l.contains("vgc")
        || l.contains("vgtray")
        || l.contains("vanguard")
        || l.contains("easyanticheat")
        || l.contains("beservice")
        || l.contains("battleye")
        || l.contains("faceit")
    {
        return (
            "anticheat",
            "Anti-Cheat",
            false,
            RiskLevel::Critical,
            false,
            true,
            "Anti-cheat ativo. Nunca encerrado pelo Clearframe.",
        );
    }

    let is_in_windows_dir = p.starts_with("c:\\windows\\")
        || p.contains("\\windowsapps\\")
        || p.contains("\\microsoft\\windows\\");

    if is_protected_process_or_service(&l)
        || l.contains("runtimebroker")
        || l.contains("taskhost")
        || l.contains("conhost")
        || l.contains("searchhost")
        || l.contains("startmenuexperiencehost")
        || l.contains("shellexperiencehost")
        || l.contains("textinputhost")
        || l.contains("ctfmon")
        || l.contains("nvdisplay")
        || l.contains("amdrsserv")
        || l.contains("webview2")
        || p.contains("\\windows\\system32\\")
        || p.contains("\\windows\\syswow64\\")
    {
        return (
            "system",
            "Windows (Sistema)",
            true,
            RiskLevel::Critical,
            false,
            false,
            "Processo essencial do Windows ou driver de vídeo/áudio. Não pode ser fechado.",
        );
    }

    // If exe path is empty, Windows hid it because it's a protected/elevated service
    if p.is_empty() {
        return (
            "system",
            "Windows / Elevado",
            true,
            RiskLevel::Critical,
            false,
            false,
            "Processo protegido ou elevado do sistema. Bloqueado por segurança.",
        );
    }

    if l.contains("msedge") {
        return (
            "browser",
            "Microsoft (Navegador)",
            true,
            RiskLevel::Safe,
            true,
            false,
            "Navegador Edge. Seguro fechar — apenas verifique se não há abas importantes sem salvar.",
        );
    }

    if l.contains("chrome") || l.contains("firefox") || l.contains("opera") || l.contains("brave") {
        return (
            "browser",
            "Navegador",
            false,
            RiskLevel::Safe,
            true,
            false,
            "Navegador web. Seguro fechar para liberar RAM — salve formulários/abas abertas antes.",
        );
    }

    if l.contains("onedrive") || l.contains("teams") || l.contains("phoneexperiencehost") || l.contains("widgets") || l.contains("copilot") || is_in_windows_dir {
        return (
            "app",
            "Windows / Microsoft",
            true,
            RiskLevel::Caution,
            true,
            false,
            "Componente/app da Microsoft em segundo plano. Pode ser fechado, mas sincronização ou recursos do app pausam até reabrir.",
        );
    }

    if l.contains("discord") || l.contains("overwolf") || l.contains("obs") || l.contains("medal") || l.contains("nvidia share") {
        return (
            "overlay",
            "Overlay / Comunicação",
            false,
            RiskLevel::Caution,
            true,
            false,
            "App de voz, overlay ou gravação. Fechar encerra chamadas ou gravações ativas.",
        );
    }

    if l.contains("icue") || l.contains("lghub") || l.contains("razer") || l.contains("synapse") || l.contains("armourycrate") || l.contains("steelseries") {
        return (
            "rgb_peripheral",
            "Periférico / Driver",
            false,
            RiskLevel::Caution,
            true,
            false,
            "Software de periférico/RGB. Fechar economiza RAM, mas macros via software e perfis RGB podem pausar.",
        );
    }

    if l.contains("steam") || l.contains("epicgameslauncher") || l.contains("riotclient") || l.contains("battle.net") || l.contains("eadesktop") || l.contains("upc.exe") {
        return (
            "launcher",
            "Launcher de Jogos",
            false,
            RiskLevel::Caution,
            true,
            false,
            "Launcher de jogos. Feche apenas os launchers que você não vai usar agora.",
        );
    }

    (
        "app",
        "App de Terceiros",
        false,
        RiskLevel::Safe,
        true,
        false,
        "Aplicativo instalado pelo usuário rodando em segundo plano. Seguro fechar se não estiver usando.",
    )
}

pub fn list_running_processes() -> Vec<ProcessItem> {
    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);

    let mut list: Vec<ProcessItem> = sys
        .processes()
        .values()
        .filter(|p| p.memory() > 10 * 1024 * 1024) // > 10 MB for clear signal
        .map(|p| {
            let name = p.name().to_string_lossy().to_string();
            let exe = p
                .exe()
                .map(|e| e.to_string_lossy().to_string())
                .unwrap_or_default();
            let (cat, source_label, is_win, risk, can_close, is_ac, expl) =
                classify_process(&name, &exe);
            ProcessItem {
                pid: p.pid().as_u32(),
                name,
                exe_path: exe,
                source_label: source_label.to_string(),
                is_windows_component: is_win,
                memory_bytes: p.memory(),
                cpu_percent: p.cpu_usage(),
                category: cat.to_string(),
                risk,
                can_close_in_game_mode: can_close,
                is_anti_cheat: is_ac,
                explanation: expl.to_string(),
            }
        })
        .collect();

    list.sort_by_key(|a| std::cmp::Reverse(a.memory_bytes));
    list.truncate(80);
    list
}

pub fn create_before_game_plan(
    store: &PlanStore,
    excluded_names: &[String],
) -> BeforeGamePlan {
    let excluded: HashSet<String> = excluded_names
        .iter()
        .map(|s| s.to_ascii_lowercase())
        .collect();

    let candidates: Vec<ProcessItem> = list_running_processes()
        .into_iter()
        .filter(|p| {
            p.can_close_in_game_mode
                && !p.is_anti_cheat
                && p.risk != RiskLevel::Critical
                && !excluded.contains(&p.name.to_ascii_lowercase())
                && matches!(
                    p.category.as_str(),
                    "browser" | "overlay" | "rgb_peripheral" | "app"
                )
        })
        .collect();

    let allowed_pids: HashSet<u32> = candidates.iter().map(|p| p.pid).collect();
    let est_ram: u64 = candidates.iter().map(|p| p.memory_bytes).sum();
    let plan_id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now();

    store.register_before_game_plan(plan_id.clone(), allowed_pids);

    BeforeGamePlan {
        plan_id,
        created_at: now.to_rfc3339(),
        expires_at: (now + chrono::Duration::minutes(10)).to_rfc3339(),
        processes: candidates,
        estimated_ram_bytes: est_ram,
    }
}

pub fn execute_before_game_plan(
    store: &PlanStore,
    plan_id: &str,
    pids: &[u32],
) -> Result<(usize, u64, Vec<String>), String> {
    let allowed = store
        .take_before_game_plan(plan_id)
        .map_err(|e| e.to_string())?;

    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);

    let mut closed = 0usize;
    let mut freed = 0u64;
    let mut failures = Vec::new();

    for &pid in pids {
        if !allowed.contains(&pid) {
            failures.push(format!("PID {pid} não fazia parte do plano validado."));
            continue;
        }
        let sys_pid = sysinfo::Pid::from_u32(pid);
        if let Some(proc_info) = sys.process(sys_pid) {
            let name = proc_info.name().to_string_lossy().to_string();
            if is_protected_process_or_service(&name) {
                failures.push(format!("{name} é protegido e foi pulado."));
                continue;
            }
            let mem = proc_info.memory();
            if proc_info.kill() {
                closed += 1;
                freed = freed.saturating_add(mem);
            } else {
                failures.push(format!("Não foi possível encerrar {name} (PID {pid})."));
            }
        }
    }

    record_audit(
        "before_game",
        "close_background_apps",
        &format!("BeforeGamePlan({plan_id}): {closed} processo(s) encerrado(s)"),
        RiskLevel::Safe,
        false,
        true,
        &format!("RAM liberada estimada: {freed} bytes; falhas: {}", failures.len()),
        true,
    );

    Ok((closed, freed, failures))
}

pub fn list_installed_programs() -> Vec<InstalledProgram> {
    let mut programs = Vec::new();
    let mut seen = HashSet::new();

    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        use winreg::RegKey;

        let roots = [
            (
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            ),
            (
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
            ),
            (
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            ),
        ];

        for (hive, path) in roots {
            let Ok(key) = RegKey::predef(hive).open_subkey(path) else {
                continue;
            };
            for sub_name in key.enum_keys().flatten() {
                let Ok(sub) = key.open_subkey(&sub_name) else {
                    continue;
                };
                let Ok(display_name): Result<String, _> = sub.get_value("DisplayName") else {
                    continue;
                };
                let clean_name = display_name.trim().to_string();
                if clean_name.is_empty() || !seen.insert(clean_name.to_ascii_lowercase()) {
                    continue;
                }
                let system_comp: u32 = sub.get_value("SystemComponent").unwrap_or(0);
                if system_comp == 1 {
                    continue;
                }

                let publisher: String = sub.get_value("Publisher").unwrap_or_default();
                let version: String = sub.get_value("DisplayVersion").unwrap_or_default();
                let size_kb: u32 = sub.get_value("EstimatedSize").unwrap_or(0);
                let install_date: String = sub.get_value("InstallDate").unwrap_or_default();
                let uninstall_string: String = sub.get_value("UninstallString").unwrap_or_default();

                let low = clean_name.to_ascii_lowercase();
                let (risk, explanation) = if low.contains("visual c++")
                    || low.contains(".net")
                    || low.contains("driver")
                    || low.contains("nvidia")
                    || low.contains("amd")
                    || low.contains("intel")
                    || low.contains("vanguard")
                    || low.contains("anticheat")
                    || low.contains("battleye")
                    || low.contains("webview2")
                {
                    (
                        RiskLevel::Critical,
                        "Dependência, driver ou anti-cheat usado por jogos e apps. Não remova sem ter certeza.",
                    )
                } else if size_kb > 500_000 {
                    (
                        RiskLevel::Caution,
                        "Programa pesado (> 500 MB). Se você não usa mais, desinstale pelo desinstalador oficial do Windows.",
                    )
                } else {
                    (
                        RiskLevel::Safe,
                        "Programa instalado pelo usuário. Pode ser desinstalado pelas Configurações do Windows se não for mais usado.",
                    )
                };

                programs.push(InstalledProgram {
                    id: sub_name,
                    name: clean_name,
                    publisher,
                    version,
                    estimated_size_bytes: u64::from(size_kb) * 1024,
                    install_date,
                    uninstall_string,
                    risk,
                    explanation: explanation.to_string(),
                });
            }
        }
    }

    programs.sort_by_key(|a| std::cmp::Reverse(a.estimated_size_bytes));
    programs.truncate(120);
    programs
}

/// Launches the official Windows uninstaller registered under Uninstall\<program_id>.
/// Never accepts an arbitrary command string from the frontend — always resolves from the Registry.
pub fn launch_program_uninstaller(program_id: &str) -> Result<(bool, String, String), String> {
    if program_id.is_empty() || program_id.contains("..") || program_id.contains('\\') {
        return Err("ID de programa inválido.".into());
    }

    let programs = list_installed_programs();
    let prog = programs
        .into_iter()
        .find(|p| p.id == program_id)
        .ok_or_else(|| "Programa não encontrado no registro do Windows.".to_string())?;

    if prog.risk == RiskLevel::Critical {
        return Err(
            "Este item está classificado como protegido (driver, runtime ou anti-cheat). Use as Configurações do Windows se realmente precisar removê-lo."
                .into(),
        );
    }

    let cmd_str = prog.uninstall_string.trim().to_string();
    if cmd_str.is_empty() {
        return Err(
            "Este programa não expõe um desinstalador direto. Use o botão 'Abrir Apps do Windows'."
                .into(),
        );
    }

    crate::system::elevation::hidden_command("cmd")
        .args(["/C", &cmd_str])
        .spawn()
        .map_err(|e| format!("Falha ao iniciar o desinstalador oficial: {e}"))?;

    record_audit(
        "programs",
        &format!("launch_uninstaller:{}", prog.name),
        &cmd_str,
        prog.risk,
        false,
        true,
        &format!("Desinstalador oficial de '{}' iniciado.", prog.name),
        false,
    );

    Ok((
        true,
        format!("Desinstalador oficial de '{}' iniciado.", prog.name),
        cmd_str,
    ))
}
