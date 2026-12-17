use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use uuid::Uuid;

use crate::audit::{load_backups, record_audit, save_backups, RemovedAppRecord};
use crate::safety::risk::RiskLevel;
use crate::system::elevation::{hidden_command, run_powershell};
use crate::system::restore::create_restore_point;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemovableApp {
    pub id: String,
    pub name: String,
    pub package_name: String,
    pub winget_id: Option<String>,
    pub store_url: Option<String>,
    pub category: String,
    pub installed: bool,
    pub risk: RiskLevel,
    pub description: String,
    pub warning: Option<String>,
    pub blocked_reason: Option<String>,
    pub remove_command: String,
    pub reinstall_command: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OneDriveStatus {
    pub installed: bool,
    pub redirected_folders: Vec<String>,
    pub is_blocked: bool,
    pub guidance: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebloatActionResult {
    pub success: bool,
    pub command_executed: String,
    pub restore_point_created: bool,
    pub restore_point_message: String,
    pub output: String,
}

struct AppCatalogEntry {
    id: &'static str,
    name: &'static str,
    package_name: &'static str,
    winget_id: Option<&'static str>,
    store_url: Option<&'static str>,
    category: &'static str,
    risk: RiskLevel,
    description: &'static str,
    warning: Option<&'static str>,
}

const CATALOG: &[AppCatalogEntry] = &[
    AppCatalogEntry {
        id: "onedrive",
        name: "Microsoft OneDrive",
        package_name: "Microsoft.OneDrive",
        winget_id: Some("Microsoft.OneDrive"),
        store_url: Some("https://www.microsoft.com/pt-br/microsoft-365/onedrive/download"),
        category: "cloud",
        risk: RiskLevel::Caution,
        description: "Sincronização em nuvem da Microsoft que roda em segundo plano no boot.",
        warning: Some("Verifique se suas pastas Documentos/Desktop não estão dentro do OneDrive antes de remover."),
    },
    AppCatalogEntry {
        id: "widgets",
        name: "Windows Web Experience Pack (Widgets)",
        package_name: "MicrosoftWindows.Client.WebExperience",
        winget_id: Some("9MSSGKG348SP"),
        store_url: Some("https://apps.microsoft.com/detail/9mssgkg348sp"),
        category: "microsoft_bloat",
        risk: RiskLevel::Safe,
        description: "Painel de Widgets e feed de notícias da barra de tarefas do Windows 11.",
        warning: None,
    },
    AppCatalogEntry {
        id: "cortana",
        name: "Cortana",
        package_name: "Microsoft.549981C3F5F10",
        winget_id: Some("9NFFX4SZZ23L"),
        store_url: Some("https://apps.microsoft.com/detail/9nffx4szz23l"),
        category: "microsoft_bloat",
        risk: RiskLevel::Safe,
        description: "Assistente legado do Windows substituído pelo Copilot.",
        warning: None,
    },
    AppCatalogEntry {
        id: "teams_personal",
        name: "Microsoft Teams (Pessoal)",
        package_name: "MicrosoftTeams",
        winget_id: Some("Microsoft.Teams"),
        store_url: Some("https://apps.microsoft.com/detail/xp8bt8dw290mpq"),
        category: "communication",
        risk: RiskLevel::Safe,
        description: "App pré-instalado do Teams pessoal (não remove o Teams corporativo instalado à parte).",
        warning: None,
    },
    AppCatalogEntry {
        id: "bing_news",
        name: "Microsoft Notícias (Bing News)",
        package_name: "Microsoft.BingNews",
        winget_id: Some("9WZDNCRFHVFW"),
        store_url: Some("https://apps.microsoft.com/detail/9wzdncrfhvfw"),
        category: "microsoft_bloat",
        risk: RiskLevel::Safe,
        description: "Leitor de notícias pré-instalado no Windows.",
        warning: None,
    },
    AppCatalogEntry {
        id: "bing_weather",
        name: "Clima (Bing Weather)",
        package_name: "Microsoft.BingWeather",
        winget_id: Some("9WZDNCRFJ3Q2"),
        store_url: Some("https://apps.microsoft.com/detail/9wzdncrfj3q2"),
        category: "microsoft_bloat",
        risk: RiskLevel::Safe,
        description: "Aplicativo de previsão do tempo pré-instalado.",
        warning: None,
    },
    AppCatalogEntry {
        id: "clipchamp",
        name: "Microsoft Clipchamp",
        package_name: "Clipchamp.Clipchamp",
        winget_id: Some("9P1J8S7CCWWT"),
        store_url: Some("https://apps.microsoft.com/detail/9p1j8s7ccwwt"),
        category: "media",
        risk: RiskLevel::Safe,
        description: "Editor de vídeo pré-instalado no Windows 11.",
        warning: None,
    },
    AppCatalogEntry {
        id: "solitaire",
        name: "Microsoft Solitaire Collection",
        package_name: "Microsoft.MicrosoftSolitaireCollection",
        winget_id: Some("9WZDNCRFHWD2"),
        store_url: Some("https://apps.microsoft.com/detail/9wzdncrfhwd2"),
        category: "microsoft_bloat",
        risk: RiskLevel::Safe,
        description: "Coleção de jogos de paciência pré-instalada.",
        warning: None,
    },
    AppCatalogEntry {
        id: "your_phone",
        name: "Vincular ao Celular (Phone Link)",
        package_name: "Microsoft.YourPhone",
        winget_id: Some("9NMPJ99VJBWV"),
        store_url: Some("https://apps.microsoft.com/detail/9nmpj99vjbwv"),
        category: "communication",
        risk: RiskLevel::Safe,
        description: "Sincronização de notificações e mensagens com Android/iOS.",
        warning: None,
    },
    AppCatalogEntry {
        id: "xbox_app",
        name: "App Xbox (PC Game Pass)",
        package_name: "Microsoft.GamingApp",
        winget_id: Some("9MV0B5HZVK9Z"),
        store_url: Some("https://apps.microsoft.com/detail/9mv0b5hzvk9z"),
        category: "xbox",
        risk: RiskLevel::Caution,
        description: "Aplicativo principal do Xbox para PC e Game Pass.",
        warning: Some("Aviso para quem joga: não remova se você usa Game Pass, jogos da Microsoft Store, controle Xbox ou grupo (Party) com amigos — jogos da Store podem parar de funcionar."),
    },
    AppCatalogEntry {
        id: "xbox_gamebar",
        name: "Xbox Game Bar (Overlay)",
        package_name: "Microsoft.XboxGamingOverlay",
        winget_id: Some("9NZKPSTSNW4P"),
        store_url: Some("https://apps.microsoft.com/detail/9nzkpstsnw4p"),
        category: "xbox",
        risk: RiskLevel::Caution,
        description: "Overlay Win+G para gravação, áudio e chat Xbox.",
        warning: Some("Aviso para quem joga: alguns jogos da Microsoft Store, controles Xbox e CPUs Ryzen X3D (parking de cores) dependem da Game Bar."),
    },
    AppCatalogEntry {
        id: "feedback_hub",
        name: "Hub de Feedback",
        package_name: "Microsoft.WindowsFeedbackHub",
        winget_id: Some("9NBLGGH4R32N"),
        store_url: Some("https://apps.microsoft.com/detail/9nblggh4r32n"),
        category: "microsoft_bloat",
        risk: RiskLevel::Safe,
        description: "App da Microsoft para enviar relatórios de bugs do Windows.",
        warning: None,
    },
];

/// Checks whether User Shell Folders (Documents, Desktop, Pictures) are redirected inside OneDrive!
pub fn check_onedrive_status() -> OneDriveStatus {
    let mut redirected = Vec::new();

    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        if let Ok(key) = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders")
        {
            let folders = [
                ("Personal", "Documentos"),
                ("Desktop", "Área de Trabalho (Desktop)"),
                ("My Pictures", "Imagens"),
                ("{F42EE2D3-909F-4907-8871-4C22FC0BF756}", "Documentos (Shell)"),
                ("{0DDD015D-B06C-45D5-8C4C-F59713854639}", "Imagens (Shell)"),
            ];
            for (reg_name, label) in folders {
                if let Ok(val) = key.get_value::<String, _>(reg_name)
                    && val.to_ascii_lowercase().contains("onedrive")
                {
                    let entry = format!("{label} → {val}");
                    if !redirected.contains(&entry) {
                        redirected.push(entry);
                    }
                }
            }
        }
    }

    let installed = std::env::var_os("LOCALAPPDATA")
        .map(|p| std::path::PathBuf::from(p).join("Microsoft").join("OneDrive").join("OneDrive.exe").exists())
        .unwrap_or(false)
        || std::path::Path::new(r"C:\Program Files\Microsoft OneDrive\OneDrive.exe").exists();

    let is_blocked = !redirected.is_empty();
    let guidance = if is_blocked {
        "REMOÇÃO BLOQUEADA POR SEGURANÇA: suas pastas pessoais estão apontando para dentro do OneDrive. Para remover sem perder arquivos ou quebrar caminhos: (1) abra o OneDrive → Configurações → Sincronização e backup → Gerenciar backup e desative Desktop/Documentos/Imagens; (2) mova seus arquivos locais de volta para C:\\Users\\SeuUsuario\\Documentos; (3) volte aqui e clique em Atualizar.".to_string()
    } else if installed {
        "Nenhuma pasta pessoal redirecionada para o OneDrive foi detectada. A remoção oficial via winget é segura e reversível.".to_string()
    } else {
        "OneDrive não está instalado ou já foi removido.".to_string()
    };

    OneDriveStatus {
        installed,
        redirected_folders: redirected,
        is_blocked,
        guidance,
    }
}

fn query_installed_appx_names() -> HashSet<String> {
    let mut names = HashSet::new();
    if let Ok(out) = run_powershell("Get-AppxPackage | Select-Object -ExpandProperty Name") {
        let text = String::from_utf8_lossy(&out.stdout);
        for line in text.lines() {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                names.insert(trimmed.to_ascii_lowercase());
            }
        }
    }
    names
}

pub fn list_removable_apps() -> Vec<RemovableApp> {
    let installed_appx = query_installed_appx_names();
    let onedrive = check_onedrive_status();

    CATALOG
        .iter()
        .map(|entry| {
            let is_installed = if entry.id == "onedrive" {
                onedrive.installed
            } else {
                installed_appx.contains(&entry.package_name.to_ascii_lowercase())
            };

            let blocked_reason = if entry.id == "onedrive" && onedrive.is_blocked {
                Some(onedrive.guidance.clone())
            } else {
                None
            };

            let remove_command = if entry.id == "onedrive" {
                "winget uninstall --id Microsoft.OneDrive --silent --accept-source-agreements"
                    .to_string()
            } else {
                format!(
                    "Get-AppxPackage -Name '{}' | Remove-AppxPackage",
                    entry.package_name
                )
            };

            let reinstall_command = if let Some(wid) = entry.winget_id {
                format!("winget install --id {wid} --accept-package-agreements --accept-source-agreements")
            } else {
                entry.store_url.unwrap_or("Microsoft Store").to_string()
            };

            RemovableApp {
                id: entry.id.to_string(),
                name: entry.name.to_string(),
                package_name: entry.package_name.to_string(),
                winget_id: entry.winget_id.map(ToString::to_string),
                store_url: entry.store_url.map(ToString::to_string),
                category: entry.category.to_string(),
                installed: is_installed,
                risk: if blocked_reason.is_some() {
                    RiskLevel::Critical
                } else {
                    entry.risk
                },
                description: entry.description.to_string(),
                warning: entry.warning.map(ToString::to_string),
                blocked_reason,
                remove_command,
                reinstall_command,
            }
        })
        .collect()
}

pub fn remove_native_app(
    app_id: &str,
    do_restore_point: bool,
    force: bool,
) -> Result<DebloatActionResult, String> {
    let entry = CATALOG
        .iter()
        .find(|e| e.id == app_id)
        .ok_or_else(|| format!("App '{app_id}' não existe no catálogo validado."))?;

    // OneDrive shell-folder redirect guard (can be explicitly overridden with `force = true`)
    if entry.id == "onedrive" && !force {
        let od = check_onedrive_status();
        if od.is_blocked {
            return Err(od.guidance);
        }
    }

    let rp = if do_restore_point {
        create_restore_point(&format!("Remover {}", entry.name))
    } else {
        crate::system::restore::RestorePointResult {
            created: false,
            message: "Ponto de restauração não solicitado.".to_string(),
        }
    };

    let (cmd_str, success, combined_output) = if entry.id == "onedrive" {
        let cmd = "winget uninstall --id Microsoft.OneDrive --silent --accept-source-agreements";
        let out = hidden_command("winget")
            .args([
                "uninstall",
                "--id",
                "Microsoft.OneDrive",
                "--silent",
                "--accept-source-agreements",
            ])
            .output()
            .map_err(|e| format!("Falha ao executar winget: {e}"))?;
        let text = format!(
            "{}\n{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        )
        .trim()
        .to_string();
        (cmd.to_string(), out.status.success(), text)
    } else {
        let cmd = format!(
            "Get-AppxPackage -Name '{}' | Remove-AppxPackage -ErrorAction Stop",
            entry.package_name
        );
        let out = run_powershell(&cmd)?;
        let text = format!(
            "{}\n{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        )
        .trim()
        .to_string();
        (cmd, out.status.success(), text)
    };

    let reinstall_cmd = entry
        .winget_id
        .map(|wid| {
            format!(
                "winget install --id {wid} --accept-package-agreements --accept-source-agreements"
            )
        })
        .unwrap_or_else(|| entry.store_url.unwrap_or("Microsoft Store").to_string());

    if success {
        let mut state = load_backups();
        state.removed_apps.retain(|r| r.package_name != entry.package_name);
        state.removed_apps.insert(
            0,
            RemovedAppRecord {
                id: Uuid::new_v4().to_string(),
                name: entry.name.to_string(),
                package_name: entry.package_name.to_string(),
                winget_id: entry.winget_id.map(ToString::to_string),
                store_url: entry.store_url.map(ToString::to_string),
                removed_at: Utc::now(),
                reinstall_command: reinstall_cmd,
                restore_point_created: rp.created,
            },
        );
        let _ = save_backups(&state);
    }

    record_audit(
        "debloat",
        &format!("remove_app:{}", entry.id),
        &cmd_str,
        entry.risk,
        false,
        success,
        &if combined_output.is_empty() {
            format!("Remoção concluída (ponto de restauração: {}).", rp.created)
        } else {
            combined_output.clone()
        },
        true,
    );

    Ok(DebloatActionResult {
        success,
        command_executed: cmd_str,
        restore_point_created: rp.created,
        restore_point_message: rp.message,
        output: if combined_output.is_empty() {
            if success {
                format!("{} removido com sucesso. Você pode reinstalar a qualquer momento pelo histórico.", entry.name)
            } else {
                "O comando terminou sem sucesso.".to_string()
            }
        } else {
            combined_output
        },
    })
}

pub fn list_removed_apps_history() -> Vec<RemovedAppRecord> {
    load_backups().removed_apps
}

pub fn reinstall_removed_app(record_id: &str) -> Result<DebloatActionResult, String> {
    let mut state = load_backups();
    let rec = state
        .removed_apps
        .iter()
        .find(|r| r.id == record_id)
        .cloned()
        .ok_or_else(|| "Registro de app removido não encontrado.".to_string())?;

    let wid = rec
        .winget_id
        .clone()
        .ok_or_else(|| "Este app deve ser reinstalado pela Microsoft Store.".to_string())?;

    let cmd = format!(
        "winget install --id {wid} --accept-package-agreements --accept-source-agreements --silent"
    );
    let out = hidden_command("winget")
        .args([
            "install",
            "--id",
            &wid,
            "--accept-package-agreements",
            "--accept-source-agreements",
            "--silent",
        ])
        .output()
        .map_err(|e| format!("Falha ao executar winget: {e}"))?;

    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    )
    .trim()
    .to_string();
    let success = out.status.success();

    if success {
        state.removed_apps.retain(|r| r.id != record_id);
        let _ = save_backups(&state);
    }

    record_audit(
        "debloat",
        &format!("reinstall_app:{}", rec.package_name),
        &cmd,
        RiskLevel::Safe,
        false,
        success,
        &text,
        true,
    );

    Ok(DebloatActionResult {
        success,
        command_executed: cmd,
        restore_point_created: false,
        restore_point_message: String::new(),
        output: if text.is_empty() && success {
            format!("{} reinstalado com sucesso!", rec.name)
        } else {
            text
        },
    })
}
