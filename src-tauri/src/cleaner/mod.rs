use chrono::{Duration, Utc};
use jwalk::WalkDir;
use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;
use uuid::Uuid;

use crate::audit::record_audit;
use crate::safety::denylist;
use crate::safety::paths::{is_file_locked, is_symlink_or_reparse, validate_safe_child};
use crate::safety::plan::{
    CleanupActionKind, CleanupCategory, CleanupPlan, CleanupTargetItem, MatchedFile, PlanStore,
};
use crate::safety::risk::RiskLevel;
use crate::system::elevation::run_powershell;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionItemResult {
    pub item_id: String,
    pub name: String,
    pub success: bool,
    pub freed_bytes: u64,
    pub removed_files: u64,
    pub skipped_locked: u64,
    pub message: String,
    pub command_executed: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupExecutionReport {
    pub plan_id: String,
    pub executed_at: String,
    pub total_freed_bytes: u64,
    pub total_removed_files: u64,
    pub total_skipped_locked: u64,
    pub results: Vec<ExecutionItemResult>,
}

struct TargetSpec {
    id: &'static str,
    name: &'static str,
    category: CleanupCategory,
    description: &'static str,
    explanation: &'static str,
    consequence: &'static str,
    paths: Vec<PathBuf>,
    file_prefix_filter: Option<&'static str>,
    min_age_days: Option<u64>,
    extensions_filter: Option<&'static [&'static str]>,
    risk: RiskLevel,
    action: CleanupActionKind,
    default_selected: bool,
    requires_admin: bool,
    reversible: bool,
    warning: Option<&'static str>,
}

fn env_path(var: &str) -> Option<PathBuf> {
    env::var_os(var).map(PathBuf::from).filter(|p| !p.as_os_str().is_empty())
}

fn measure_directory(
    root: &Path,
    prefix: Option<&str>,
    min_age_days: Option<u64>,
    exts: Option<&[&str]>,
) -> (u64, u64, Vec<MatchedFile>) {
    if !root.exists() || is_symlink_or_reparse(root) {
        return (0, 0, Vec::new());
    }

    if root.is_file() {
        if denylist::is_protected_path(root).is_some() {
            return (0, 0, Vec::new());
        }
        let size = fs::symlink_metadata(root).map(|m| m.len()).unwrap_or(0);
        let name = root
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        return (
            size,
            1,
            vec![MatchedFile {
                name,
                path: root.to_string_lossy().to_string(),
                size_bytes: size,
            }],
        );
    }

    let cutoff = min_age_days.map(|days| {
        SystemTime::now()
            .checked_sub(std::time::Duration::from_secs(days * 86_400))
            .unwrap_or(SystemTime::UNIX_EPOCH)
    });

    let mut total_bytes = 0u64;
    let mut file_count = 0u64;
    let mut matched: Vec<MatchedFile> = Vec::new();

    for entry in WalkDir::new(root).follow_links(false).into_iter().flatten() {
        let p = entry.path();
        if p == root || is_symlink_or_reparse(&p) {
            continue;
        }
        if denylist::is_protected_path(&p).is_some() {
            continue;
        }
        if !entry.file_type().is_file() {
            continue;
        }
        if let Some(pref) = prefix {
            let fname = p
                .file_name()
                .map(|n| n.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            if !fname.starts_with(pref) {
                continue;
            }
        }
        if let Some(allowed_exts) = exts {
            let ext = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if !allowed_exts.iter().any(|e| *e == ext) {
                continue;
            }
        }
        if let Ok(meta) = entry.metadata() {
            if let Some(cut) = cutoff
                && let Ok(modified) = meta.modified()
                && modified > cut
            {
                continue;
            }
            let sz = meta.len();
            total_bytes = total_bytes.saturating_add(sz);
            file_count = file_count.saturating_add(1);
            if matched.len() < 200 {
                let name = p
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default();
                matched.push(MatchedFile {
                    name,
                    path: p.to_string_lossy().to_string(),
                    size_bytes: sz,
                });
            }
        }
    }

    matched.sort_unstable_by_key(|a| std::cmp::Reverse(a.size_bytes));
    matched.truncate(50);
    (total_bytes, file_count, matched)
}

/// Measures the Windows Recycle Bin size, item count, and largest items via Shell.Application.
fn measure_recycle_bin() -> (u64, u64, Vec<MatchedFile>) {
    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$shell = New-Object -ComObject Shell.Application
$bin = $shell.NameSpace(10)
$items = @($bin.Items())
$total = [int64]0
$list = New-Object System.Collections.ArrayList
foreach ($it in $items) {
    $sz = [int64]$it.Size
    if ($sz -lt 0) { $sz = 0 }
    $total += $sz
    [void]$list.Add([PSCustomObject]@{ name = [string]$it.Name; path = [string]$it.Path; sizeBytes = $sz })
}
$top = @($list | Sort-Object sizeBytes -Descending | Select-Object -First 40)
[PSCustomObject]@{
    totalBytes = $total
    count = $items.Count
    files = $top
} | ConvertTo-Json -Depth 3 -Compress
"#;

    let Ok(out) = run_powershell(script) else {
        return (0, 0, Vec::new());
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let Ok(val) = serde_json::from_str::<serde_json::Value>(text.trim()) else {
        return (0, 0, Vec::new());
    };
    let total = val["totalBytes"].as_u64().unwrap_or(0);
    let count = val["count"].as_u64().unwrap_or(0);
    let files = match &val["files"] {
        serde_json::Value::Array(arr) => arr
            .iter()
            .filter_map(|x| {
                Some(MatchedFile {
                    name: x["name"].as_str()?.to_string(),
                    path: x["path"].as_str().unwrap_or("").to_string(),
                    size_bytes: x["sizeBytes"].as_u64().unwrap_or(0),
                })
            })
            .collect(),
        serde_json::Value::Object(obj) => {
            if let Some(name) = obj.get("name").and_then(|v| v.as_str()) {
                vec![MatchedFile {
                    name: name.to_string(),
                    path: obj
                        .get("path")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    size_bytes: obj.get("sizeBytes").and_then(|v| v.as_u64()).unwrap_or(0),
                }]
            } else {
                Vec::new()
            }
        }
        _ => Vec::new(),
    };

    (total, count, files)
}

fn empty_recycle_bin() -> Result<(), String> {
    let out = run_powershell("Clear-RecycleBin -Force -ErrorAction SilentlyContinue")?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

fn build_catalog() -> Vec<TargetSpec> {
    let local_app = env_path("LOCALAPPDATA").unwrap_or_else(|| PathBuf::from(r"C:\Users\Public"));
    let roaming_app = env_path("APPDATA").unwrap_or_else(|| PathBuf::from(r"C:\Users\Public"));
    let temp_dir = env_path("TEMP").unwrap_or_else(|| local_app.join("Temp"));
    let program_data = env_path("PROGRAMDATA").unwrap_or_else(|| PathBuf::from(r"C:\ProgramData"));
    let windir = env_path("WINDIR").unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    let downloads = dirs::download_dir().unwrap_or_else(|| PathBuf::from(r"C:\Users\Public\Downloads"));

    let mut specs = vec![
        // --- SYSTEM ---
        TargetSpec {
            id: "sys_user_temp",
            name: "Temporários do usuário (%TEMP%)",
            category: CleanupCategory::System,
            description: "Arquivos temporários criados por instaladores e aplicativos.",
            explanation: "Programas extraem dados aqui durante a execução e muitas vezes esquecem de apagar depois.",
            consequence: "Libera espaço com segurança. Arquivos em uso são pulados automaticamente.",
            paths: vec![temp_dir],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: false,
            reversible: false,
            warning: None,
        },
        TargetSpec {
            id: "sys_windows_temp",
            name: "Temporários do Windows (C:\\Windows\\Temp)",
            category: CleanupCategory::System,
            description: "Pasta temporária global usada por serviços e instaladores do sistema.",
            explanation: "Acumula logs de instalação e arquivos temporários antigos do Windows.",
            consequence: "Libera espaço sem afetar programas instalados. Requer Administrador para alguns arquivos.",
            paths: vec![windir.join("Temp")],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: true,
            reversible: false,
            warning: None,
        },
        TargetSpec {
            id: "sys_wu_cache",
            name: "Cache do Windows Update",
            category: CleanupCategory::System,
            description: "Pacotes já baixados em SoftwareDistribution\\Download.",
            explanation: "Guarda arquivos de atualizações já instaladas ou interrompidas.",
            consequence: "Se uma atualização estiver pendente, o Windows simplesmente baixa novamente. Requer Administrador.",
            paths: vec![windir.join("SoftwareDistribution").join("Download")],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: false,
            requires_admin: true,
            reversible: false,
            warning: Some("Recomendado apenas quando nenhuma atualização do Windows estiver em andamento."),
        },
        TargetSpec {
            id: "sys_thumbnails",
            name: "Cache de miniaturas do Explorer",
            category: CleanupCategory::System,
            description: "Arquivos thumbcache_*.db usados para pré-visualizar imagens e vídeos.",
            explanation: "O Explorer guarda miniaturas em cache para abrir pastas de fotos mais rápido.",
            consequence: "O Windows recria as miniaturas automaticamente conforme você navega nas pastas.",
            paths: vec![local_app.join("Microsoft").join("Windows").join("Explorer")],
            file_prefix_filter: Some("thumbcache_"),
            min_age_days: None,
            extensions_filter: Some(&["db"]),
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: false,
            reversible: false,
            warning: None,
        },
        TargetSpec {
            id: "sys_old_logs",
            name: "Logs antigos do Windows",
            category: CleanupCategory::System,
            description: "Registros antigos em C:\\Windows\\Logs (CBS, DISM).",
            explanation: "Logs de diagnóstico gerados por ferramentas de manutenção do Windows.",
            consequence: "Não afeta o sistema; novos logs são criados quando necessários.",
            paths: vec![windir.join("Logs").join("CBS"), windir.join("Logs").join("DISM")],
            file_prefix_filter: None,
            min_age_days: Some(7),
            extensions_filter: Some(&["log", "cab"]),
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: false,
            requires_admin: true,
            reversible: false,
            warning: None,
        },
        TargetSpec {
            id: "sys_recycle_bin",
            name: "Lixeira do Windows",
            category: CleanupCategory::System,
            description: "Arquivos e pastas excluídos que ainda ocupam espaço na Lixeira.",
            explanation: "Itens enviados para a Lixeira continuam ocupando espaço no disco até ela ser esvaziada.",
            consequence: "Esvazia a Lixeira permanentemente. Revise os arquivos listados antes de confirmar.",
            paths: vec![PathBuf::from(r"C:\$Recycle.Bin")],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Caution,
            action: CleanupActionKind::EmptyRecycleBin,
            default_selected: false,
            requires_admin: false,
            reversible: false,
            warning: Some("Esvaziar a Lixeira remove esses itens permanentemente — confira a lista antes de confirmar."),
        },
        TargetSpec {
            id: "sys_old_installers",
            name: "Instaladores antigos em Downloads (+30 dias)",
            category: CleanupCategory::System,
            description: "Arquivos .exe e .msi na pasta Downloads com mais de 30 dias.",
            explanation: "Instaladores esquecidos após instalar jogos, drivers ou programas.",
            consequence: "Movidos para a Lixeira do Windows (você pode restaurar se ainda precisar de algum).",
            paths: vec![downloads],
            file_prefix_filter: None,
            min_age_days: Some(30),
            extensions_filter: Some(&["exe", "msi"]),
            risk: RiskLevel::Caution,
            action: CleanupActionKind::MoveToTrash,
            default_selected: false,
            requires_admin: false,
            reversible: true,
            warning: Some("Revise antes de confirmar: instaladores serão enviados para a Lixeira."),
        },

        // --- GAMING & GPU SHADER CACHES ---
        TargetSpec {
            id: "gpu_directx_cache",
            name: "DirectX Shader Cache (D3DSCache)",
            category: CleanupCategory::GamingGpu,
            description: "Shaders pré-compilados pelo DirectX para jogos.",
            explanation: "Após atualizar drivers ou jogos, shaders antigos podem acumular espaço ou causar micro-travamentos.",
            consequence: "O primeiro carregamento de cada jogo ficará um pouco mais lento enquanto os shaders são recompilados.",
            paths: vec![local_app.join("D3DSCache")],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: false,
            reversible: false,
            warning: Some("Aviso para quem joga: o primeiro carregamento dos jogos após limpar shaders pode ficar mais lento até recompilar."),
        },
        TargetSpec {
            id: "gpu_nvidia_cache",
            name: "NVIDIA Shader Cache (DXCache / GLCache)",
            category: CleanupCategory::GamingGpu,
            description: "Caches de shaders DirectX, OpenGL e Compute da placa NVIDIA.",
            explanation: "Ficam em AppData\\Local\\NVIDIA\\DXCache e GLCache. Útil limpar depois de trocar driver.",
            consequence: "Shaders serão recompilados ao abrir os jogos; o primeiro carregamento pode demorar um pouco mais.",
            paths: vec![
                local_app.join("NVIDIA").join("DXCache"),
                local_app.join("NVIDIA").join("GLCache"),
                roaming_app.join("NVIDIA").join("ComputeCache"),
            ],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: false,
            reversible: false,
            warning: Some("Aviso para quem joga: os jogos vão recompilar shaders na primeira execução após a limpeza."),
        },
        TargetSpec {
            id: "gpu_amd_cache",
            name: "AMD Shader Cache (DxCache / GLCache)",
            category: CleanupCategory::GamingGpu,
            description: "Caches de shaders DirectX e OpenGL da placa AMD Radeon.",
            explanation: "Guarda shaders compilados pelo driver Adrenalin.",
            consequence: "Os jogos recompilam shaders na primeira vez que você abrir após a limpeza.",
            paths: vec![
                local_app.join("AMD").join("DxCache"),
                local_app.join("AMD").join("GLCache"),
            ],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: false,
            reversible: false,
            warning: Some("Aviso para quem joga: os jogos vão recompilar shaders na primeira execução após a limpeza."),
        },

        // --- LAUNCHERS ---
        TargetSpec {
            id: "launcher_steam_cache",
            name: "Steam — Cache web e logs",
            category: CleanupCategory::Launchers,
            description: "Cache do navegador interno (htmlcache) e logs do cliente Steam.",
            explanation: "Não toca nos seus jogos instalados nem na pasta Steam\\userdata (saves).",
            consequence: "Você pode precisar recarregar imagens da loja Steam na próxima abertura.",
            paths: vec![
                local_app.join("Steam").join("htmlcache"),
                PathBuf::from(r"C:\Program Files (x86)\Steam\logs"),
                PathBuf::from(r"C:\Program Files (x86)\Steam\appcache\httpcache"),
            ],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: false,
            reversible: false,
            warning: None,
        },
        TargetSpec {
            id: "launcher_epic_cache",
            name: "Epic Games Launcher — Cache web e logs",
            category: CleanupCategory::Launchers,
            description: "Logs e webcache do Epic Games Launcher.",
            explanation: "Remove apenas cache de interface e logs, preservando jogos e saves.",
            consequence: "A interface da Epic recarrega imagens e vitrine na próxima abertura.",
            paths: vec![
                local_app.join("EpicGamesLauncher").join("Saved").join("Logs"),
                local_app.join("EpicGamesLauncher").join("Saved").join("webcache"),
                local_app.join("EpicGamesLauncher").join("Saved").join("webcache_4430"),
            ],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: false,
            reversible: false,
            warning: None,
        },
        TargetSpec {
            id: "launcher_riot_logs",
            name: "Riot Client — Logs e relatórios de crash",
            category: CleanupCategory::Launchers,
            description: "Apenas logs do Riot Client (nunca toca no Riot Vanguard).",
            explanation: "Logs de texto acumulados pelo Riot Client. O anti-cheat Vanguard é protegido pela denylist.",
            consequence: "Libera espaço sem afetar Valorant, League of Legends ou Vanguard.",
            paths: vec![
                local_app.join("Riot Games").join("Riot Client").join("Logs"),
                local_app.join("Riot Games").join("Riot Client").join("Crashes"),
            ],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: false,
            reversible: false,
            warning: None,
        },
        TargetSpec {
            id: "launcher_battlenet_cache",
            name: "Battle.net — Cache de navegador e logs",
            category: CleanupCategory::Launchers,
            description: "BrowserCache e arquivos temporários do Battle.net.",
            explanation: "Cache visual do launcher da Blizzard, sem tocar nos arquivos dos jogos.",
            consequence: "A loja e notícias do Battle.net recarregam normalmente na próxima abertura.",
            paths: vec![
                local_app.join("Battle.net").join("BrowserCache"),
                program_data.join("Blizzard Entertainment").join("Battle.net").join("Cache"),
            ],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: false,
            reversible: false,
            warning: None,
        },

        // --- CRASH DUMPS ---
        TargetSpec {
            id: "crash_user_dumps",
            name: "CrashDumps de jogos e apps",
            category: CleanupCategory::CrashDumps,
            description: "Arquivos .dmp gerados quando jogos ou programas fecham sozinhos.",
            explanation: "Podem chegar a vários gigabytes em AppData\\Local\\CrashDumps.",
            consequence: "Remove apenas registros de travamentos passados.",
            paths: vec![local_app.join("CrashDumps")],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: true,
            requires_admin: false,
            reversible: false,
            warning: None,
        },
        TargetSpec {
            id: "crash_windows_minidump",
            name: "Windows Minidump e MEMORY.DMP",
            category: CleanupCategory::CrashDumps,
            description: "Dumps de tela azul (BSOD) gravados pelo Windows.",
            explanation: "Úteis apenas se você estiver depurando uma tela azul recente.",
            consequence: "Libera espaço em C:\\Windows\\Minidump e MEMORY.DMP (requer Administrador).",
            paths: vec![windir.join("Minidump"), windir.join("MEMORY.DMP")],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Safe,
            action: CleanupActionKind::DeletePermanent,
            default_selected: false,
            requires_admin: true,
            reversible: false,
            warning: None,
        },

        // --- DEV CACHES (OPTIONAL, OFF BY DEFAULT) ---
        TargetSpec {
            id: "dev_npm_cache",
            name: "Cache do npm (npm-cache)",
            category: CleanupCategory::Dev,
            description: "Pacotes Node.js baixados anteriormente pelo npm.",
            explanation: "Acelera instalações offline, mas costuma crescer vários gigabytes com o tempo.",
            consequence: "O npm baixa novamente apenas o que precisar na próxima instalação.",
            paths: vec![local_app.join("npm-cache"), roaming_app.join("npm-cache")],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Caution,
            action: CleanupActionKind::MoveToTrash,
            default_selected: false,
            requires_admin: false,
            reversible: true,
            warning: Some("Opcional para desenvolvedores: movido para a Lixeira."),
        },
        TargetSpec {
            id: "dev_pip_cache",
            name: "Cache do pip (Python)",
            category: CleanupCategory::Dev,
            description: "Wheels e pacotes Python armazenados em cache local.",
            explanation: "Fica em AppData\\Local\\pip\\Cache.",
            consequence: "Novas instalações com pip baixam os pacotes novamente.",
            paths: vec![local_app.join("pip").join("Cache")],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Caution,
            action: CleanupActionKind::MoveToTrash,
            default_selected: false,
            requires_admin: false,
            reversible: true,
            warning: None,
        },
        TargetSpec {
            id: "dev_vscode_cache",
            name: "Cache do VS Code",
            category: CleanupCategory::Dev,
            description: "Cache de interface e dados compilados em AppData\\Roaming\\Code\\Cache.",
            explanation: "Não toca nas suas extensões, configurações (settings.json) nem projetos.",
            consequence: "O VS Code recria o cache na próxima abertura.",
            paths: vec![
                roaming_app.join("Code").join("Cache"),
                roaming_app.join("Code").join("CachedData"),
                roaming_app.join("Code").join("Code Cache"),
            ],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Caution,
            action: CleanupActionKind::MoveToTrash,
            default_selected: false,
            requires_admin: false,
            reversible: true,
            warning: None,
        },
    ];

    // Check Docker WSL vhdx size as informational/caution entry (never deleted blindly!)
    let docker_wsl = local_app.join("Docker").join("wsl");
    if docker_wsl.exists() {
        specs.push(TargetSpec {
            id: "dev_docker_info",
            name: "Docker Desktop (use `docker system prune`)",
            category: CleanupCategory::Dev,
            description: "Disco virtual do Docker detectado (protegido contra exclusão direta).",
            explanation: "Imagens e volumes do Docker não devem ser apagados diretamente no disco para não corromper containers.",
            consequence: "Bloqueado para exclusão direta: rode `docker system prune` no terminal quando quiser limpar.",
            paths: vec![docker_wsl],
            file_prefix_filter: None,
            min_age_days: None,
            extensions_filter: None,
            risk: RiskLevel::Critical,
            action: CleanupActionKind::Blocked,
            default_selected: false,
            requires_admin: false,
            reversible: false,
            warning: Some("Protegido: use `docker system prune -a` pelo CLI oficial do Docker."),
        });
    }

    specs
}

pub fn create_cleanup_plan(
    store: &PlanStore,
    categories: &[CleanupCategory],
    include_dev: bool,
) -> CleanupPlan {
    let catalog = build_catalog();
    let mut items = Vec::new();
    let mut total_bytes = 0u64;
    let mut safe_bytes = 0u64;
    let mut caution_bytes = 0u64;

    for spec in catalog {
        if !categories.is_empty() && !categories.contains(&spec.category) {
            continue;
        }
        if spec.category == CleanupCategory::Dev && !include_dev {
            continue;
        }

        let (item_bytes, item_files, existing_paths, matched_files) =
            if spec.action == CleanupActionKind::EmptyRecycleBin {
                let (b, c, mf) = measure_recycle_bin();
                (b, c, vec!["Lixeira do Windows ($Recycle.Bin)".to_string()], mf)
            } else {
                let mut item_bytes = 0u64;
                let mut item_files = 0u64;
                let mut existing_paths = Vec::new();
                let mut matched_files = Vec::new();

                for p in &spec.paths {
                    if p.exists() {
                        let (b, c, mf) = measure_directory(
                            p,
                            spec.file_prefix_filter,
                            spec.min_age_days,
                            spec.extensions_filter,
                        );
                        item_bytes = item_bytes.saturating_add(b);
                        item_files = item_files.saturating_add(c);
                        existing_paths.push(p.to_string_lossy().to_string());
                        matched_files.extend(mf);
                    }
                }
                matched_files.sort_unstable_by_key(|a| std::cmp::Reverse(a.size_bytes));
                matched_files.truncate(50);
                (item_bytes, item_files, existing_paths, matched_files)
            };

        let cmd_preview = if existing_paths.is_empty() {
            "Nenhum diretório encontrado nesta máquina.".to_string()
        } else if spec.action == CleanupActionKind::Blocked {
            "docker system prune".to_string()
        } else if spec.action == CleanupActionKind::EmptyRecycleBin {
            "Clear-RecycleBin -Force".to_string()
        } else if spec.action == CleanupActionKind::MoveToTrash {
            format!("MoveToRecycleBin:\n{}", existing_paths.join("\n"))
        } else {
            format!("RemoveSafeCacheFiles:\n{}", existing_paths.join("\n"))
        };

        if spec.risk != RiskLevel::Critical {
            total_bytes = total_bytes.saturating_add(item_bytes);
            match spec.risk {
                RiskLevel::Safe => safe_bytes = safe_bytes.saturating_add(item_bytes),
                RiskLevel::Caution => caution_bytes = caution_bytes.saturating_add(item_bytes),
                RiskLevel::Critical => {}
            }
        }

        items.push(CleanupTargetItem {
            id: spec.id.to_string(),
            name: spec.name.to_string(),
            category: spec.category,
            description: spec.description.to_string(),
            explanation: spec.explanation.to_string(),
            consequence: spec.consequence.to_string(),
            paths: existing_paths,
            matched_files,
            size_bytes: item_bytes,
            file_count: item_files,
            risk: spec.risk,
            action: spec.action,
            default_selected: spec.default_selected && item_bytes > 0,
            requires_admin: spec.requires_admin,
            reversible: spec.reversible,
            warning: spec.warning.map(ToString::to_string),
            command_preview: cmd_preview,
        });
    }

    let now = Utc::now();
    let plan = CleanupPlan {
        plan_id: Uuid::new_v4().to_string(),
        created_at: now,
        expires_at: now + Duration::minutes(15),
        dry_run: true,
        total_bytes,
        safe_bytes,
        caution_bytes,
        items,
    };

    record_audit(
        "cleaner",
        "scan_dry_run",
        &format!("scan_cleanup(plan={})", plan.plan_id),
        RiskLevel::Safe,
        true,
        true,
        &format!(
            "Dry-Run concluído: {} itens analisados, {} bytes estimados.",
            plan.items.len(),
            plan.total_bytes
        ),
        true,
    );

    store.insert_cleanup_plan(plan.clone());
    plan
}

pub fn quick_reclaimable_estimate() -> u64 {
    let local_app = env_path("LOCALAPPDATA").unwrap_or_else(|| PathBuf::from(r"C:\Users\Public"));
    let temp_dir = env_path("TEMP").unwrap_or_else(|| local_app.join("Temp"));
    let roots = [
        temp_dir,
        local_app.join("D3DSCache"),
        local_app.join("NVIDIA").join("DXCache"),
        local_app.join("AMD").join("DxCache"),
        local_app.join("CrashDumps"),
    ];
    roots
        .iter()
        .map(|r| measure_directory(r, None, None, None).0)
        .sum()
}

/// Executes removal inside `root` obeying strict safety rules:
/// - Revalidates every child path (`validate_safe_child`)
/// - Never follows symlinks / junctions
/// - Skips locked/in-use files
/// - Moves Caution items to Recycle Bin; permanently deletes only Safe items
pub fn clean_root_safely(
    root: &Path,
    action: CleanupActionKind,
    prefix_filter: Option<&str>,
    min_age_days: Option<u64>,
    ext_filter: Option<&[&str]>,
) -> (u64, u64, u64) {
    if !root.exists() || is_symlink_or_reparse(root) || action == CleanupActionKind::Blocked {
        return (0, 0, 0);
    }

    let cutoff = min_age_days.map(|days| {
        SystemTime::now()
            .checked_sub(std::time::Duration::from_secs(days * 86_400))
            .unwrap_or(SystemTime::UNIX_EPOCH)
    });

    if root.is_file() {
        if denylist::is_protected_path(root).is_some() || is_file_locked(root) {
            return (0, 0, 1);
        }
        let len = fs::symlink_metadata(root).map(|m| m.len()).unwrap_or(0);
        let ok = match action {
            CleanupActionKind::MoveToTrash => trash::delete(root).is_ok(),
            CleanupActionKind::DeletePermanent => fs::remove_file(root).is_ok(),
            _ => false,
        };
        return if ok { (len, 1, 0) } else { (0, 0, 1) };
    }

    let mut freed = 0u64;
    let mut removed = 0u64;
    let mut skipped_locked = 0u64;

    let mut candidate_files: Vec<PathBuf> = Vec::new();
    for entry in WalkDir::new(root).follow_links(false).into_iter().flatten() {
        let p = entry.path();
        if p == root || !entry.file_type().is_file() {
            continue;
        }
        if let Some(pref) = prefix_filter {
            let fname = p
                .file_name()
                .map(|n| n.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            if !fname.starts_with(pref) {
                continue;
            }
        }
        if let Some(exts) = ext_filter {
            let ext = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if !exts.iter().any(|e| *e == ext) {
                continue;
            }
        }
        if let Some(cut) = cutoff
            && let Ok(meta) = entry.metadata()
            && let Ok(modified) = meta.modified()
            && modified > cut
        {
            continue;
        }
        candidate_files.push(p);
    }

    for file_path in candidate_files {
        let Ok(validated) = validate_safe_child(root, &file_path) else {
            skipped_locked += 1;
            continue;
        };
        if is_file_locked(&validated) {
            skipped_locked += 1;
            continue;
        }
        let len = fs::symlink_metadata(&validated).map(|m| m.len()).unwrap_or(0);
        let ok = match action {
            CleanupActionKind::MoveToTrash => trash::delete(&validated).is_ok(),
            CleanupActionKind::DeletePermanent => fs::remove_file(&validated).is_ok(),
            _ => false,
        };
        if ok {
            freed = freed.saturating_add(len);
            removed = removed.saturating_add(1);
        } else {
            skipped_locked += 1;
        }
    }

    (freed, removed, skipped_locked)
}

pub fn execute_validated_plan(
    store: &PlanStore,
    plan_id: &str,
    selected_ids: &[String],
) -> Result<CleanupExecutionReport, String> {
    let (plan, selected_items) = store
        .take_and_validate_cleanup_plan(plan_id, selected_ids)
        .map_err(|e| e.to_string())?;

    let catalog = build_catalog();
    let mut results = Vec::new();
    let mut total_freed = 0u64;
    let mut total_removed = 0u64;
    let mut total_skipped = 0u64;

    for item in selected_items {
        let spec = catalog.iter().find(|s| s.id == item.id);
        let (prefix, min_age, exts) = spec
            .map(|s| (s.file_prefix_filter, s.min_age_days, s.extensions_filter))
            .unwrap_or((None, None, None));

        let mut freed = 0u64;
        let mut removed = 0u64;
        let mut skipped = 0u64;
        let mut item_ok = true;
        let mut custom_err: Option<String> = None;

        if item.action == CleanupActionKind::EmptyRecycleBin {
            match empty_recycle_bin() {
                Ok(()) => {
                    freed = item.size_bytes;
                    removed = item.file_count;
                }
                Err(e) => {
                    item_ok = false;
                    custom_err = Some(format!("Falha ao esvaziar Lixeira: {e}"));
                }
            }
        } else {
            for p_str in &item.paths {
                let p = PathBuf::from(p_str);
                let (f, r, s) = clean_root_safely(&p, item.action, prefix, min_age, exts);
                freed = freed.saturating_add(f);
                removed = removed.saturating_add(r);
                skipped = skipped.saturating_add(s);
            }
        }

        total_freed = total_freed.saturating_add(freed);
        total_removed = total_removed.saturating_add(removed);
        total_skipped = total_skipped.saturating_add(skipped);

        let msg = if let Some(err) = custom_err {
            err
        } else if item.action == CleanupActionKind::EmptyRecycleBin {
            format!("Lixeira esvaziada ({removed} item(ns) removido(s)).")
        } else if skipped > 0 {
            format!("{removed} arquivo(s) limpo(s), {skipped} em uso/protegido(s) pulado(s).")
        } else {
            format!("{removed} arquivo(s) limpo(s) com sucesso.")
        };

        record_audit(
            "cleaner",
            &format!("clean:{}", item.id),
            &item.command_preview,
            item.risk,
            false,
            item_ok,
            &format!("Liberados {freed} bytes; {msg}"),
            item.reversible,
        );

        results.push(ExecutionItemResult {
            item_id: item.id,
            name: item.name,
            success: item_ok,
            freed_bytes: freed,
            removed_files: removed,
            skipped_locked: skipped,
            message: msg,
            command_executed: item.command_preview,
        });
    }

    Ok(CleanupExecutionReport {
        plan_id: plan.plan_id,
        executed_at: Utc::now().to_rfc3339(),
        total_freed_bytes: total_freed,
        total_removed_files: total_removed,
        total_skipped_locked: total_skipped,
        results,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn cleans_safe_files_and_skips_protected_save_in_tempdir() {
        let dir = tempdir().expect("tempdir");
        let safe1 = dir.path().join("cache1.tmp");
        let safe2 = dir.path().join("shader.bin");
        let protected_save = dir.path().join("player1.sav");

        fs::write(&safe1, vec![0u8; 1024]).unwrap();
        fs::write(&safe2, vec![1u8; 2048]).unwrap();
        fs::write(&protected_save, vec![2u8; 512]).unwrap();

        let (freed, removed, skipped) =
            clean_root_safely(dir.path(), CleanupActionKind::DeletePermanent, None, None, None);

        assert_eq!(removed, 2);
        assert_eq!(freed, 3072);
        assert_eq!(skipped, 1);
        assert!(!safe1.exists());
        assert!(!safe2.exists());
        assert!(protected_save.exists(), "Game save MUST NEVER be deleted");
    }
}
