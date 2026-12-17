use serde::{Deserialize, Serialize};
use std::path::Path;

use super::denylist;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RiskLevel {
    Safe,
    Caution,
    Critical,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanIDeleteAnswer {
    pub path: String,
    pub name: String,
    pub risk: RiskLevel,
    pub can_delete: bool,
    pub recommended_action: String,
    pub what_is_it: String,
    pub risk_reason: String,
    pub what_happens_if_deleted: String,
}

pub fn classify_path(path: &Path) -> RiskLevel {
    if denylist::is_protected_path(path).is_some() {
        return RiskLevel::Critical;
    }

    let norm = path.to_string_lossy().to_ascii_lowercase().replace('/', "\\");

    // Clearly safe regenerable cache/temp directories
    let safe_markers = [
        "\\appdata\\local\\temp\\",
        "\\windows\\temp\\",
        "\\d3dscache",
        "\\nvidia\\dxcache",
        "\\nvidia\\glcache",
        "\\nvidia\\computecache",
        "\\amd\\dxcache",
        "\\amd\\glcache",
        "\\crashdumps",
        "\\windows\\minidump",
        "\\softwaredistribution\\download",
        "\\steam\\htmlcache",
        "\\epicgameslauncher\\saved\\logs",
        "\\epicgameslauncher\\saved\\webcache",
        "\\riot client\\logs",
        "\\battle.net\\browsercache",
        "\\npm-cache",
        "\\pip\\cache",
    ];

    if safe_markers.iter().any(|m| norm.contains(m)) {
        return RiskLevel::Safe;
    }

    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        let ext_l = ext.to_ascii_lowercase();
        if matches!(ext_l.as_str(), "tmp" | "dmp" | "log" | "bak")
            && !norm.contains("\\windows\\system")
        {
            return RiskLevel::Safe;
        }
        if matches!(ext_l.as_str(), "sys" | "dll" | "drv" | "cat" | "mui") {
            return RiskLevel::Critical;
        }
    }

    RiskLevel::Caution
}

pub fn explain_path_ptbr(path: &Path) -> CanIDeleteAnswer {
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string());
    let path_str = path.to_string_lossy().to_string();
    let norm = path_str.to_ascii_lowercase().replace('/', "\\");

    if let Some(reason) = denylist::is_protected_path(path) {
        return CanIDeleteAnswer {
            path: path_str,
            name,
            risk: RiskLevel::Critical,
            can_delete: false,
            recommended_action: "blocked".to_string(),
            what_is_it: format!("Item protegido pelo sistema de segurança ({reason})."),
            risk_reason:
                "Pertence à lista de proteção (denylist) que impede danos ao Windows, anti-cheats ou saves de jogos."
                    .to_string(),
            what_happens_if_deleted:
                "A remoção está bloqueada pelo Clearframe. Apagar manualmente pode impedir o Windows ou jogos de abrir, ou destruir saves."
                    .to_string(),
        };
    }

    let risk = classify_path(path);

    if norm.contains("dxcache") || norm.contains("glcache") || norm.contains("d3dscache") {
        return CanIDeleteAnswer {
            path: path_str,
            name,
            risk: RiskLevel::Safe,
            can_delete: true,
            recommended_action: "trash".to_string(),
            what_is_it: "Cache de shaders compilados pela placa de vídeo (DirectX / NVIDIA / AMD)."
                .to_string(),
            risk_reason: "Seguro: shaders são recriados automaticamente quando você abre os jogos."
                .to_string(),
            what_happens_if_deleted:
                "Libera espaço e pode reduzir travamentos após trocar o driver da GPU. O primeiro carregamento de cada jogo ficará um pouco mais lento enquanto os shaders são recompilados."
                    .to_string(),
        };
    }

    if norm.contains("\\temp\\") || norm.ends_with("\\temp") {
        return CanIDeleteAnswer {
            path: path_str,
            name,
            risk: RiskLevel::Safe,
            can_delete: true,
            recommended_action: "trash".to_string(),
            what_is_it: "Arquivo ou pasta temporária criada por instaladores e programas."
                .to_string(),
            risk_reason: "Seguro: arquivos temporários fora de uso não são necessários."
                .to_string(),
            what_happens_if_deleted:
                "Libera espaço em disco imediatamente. Arquivos em uso são pulados automaticamente."
                    .to_string(),
        };
    }

    if norm.contains("\\downloads\\") {
        return CanIDeleteAnswer {
            path: path_str,
            name,
            risk: RiskLevel::Caution,
            can_delete: true,
            recommended_action: "trash".to_string(),
            what_is_it: "Arquivo baixado pelo usuário na pasta Downloads.".to_string(),
            risk_reason:
                "Atenção: pode ser um instalador antigo que não serve mais, ou um arquivo pessoal importante."
                    .to_string(),
            what_happens_if_deleted:
                "Será enviado para a Lixeira do Windows, de onde você pode restaurar se precisar."
                    .to_string(),
        };
    }

    if norm.contains("\\steamapps\\") || norm.contains("\\epic games\\") || norm.contains("\\riot games\\") {
        return CanIDeleteAnswer {
            path: path_str,
            name,
            risk: RiskLevel::Caution,
            can_delete: true,
            recommended_action: "manual".to_string(),
            what_is_it: "Pasta ou arquivo relacionado a jogos ou launchers instalados.".to_string(),
            risk_reason:
                "Atenção: prefira desinstalar jogos pelo próprio launcher (Steam/Epic/Riot) para evitar registros órfãos."
                    .to_string(),
            what_happens_if_deleted:
                "Se o jogo ainda estiver instalado, ele deixará de abrir até você verificar a integridade ou reinstalar. Se for pasta sobrando de jogo já desinstalado, enviar para a Lixeira libera espaço."
                    .to_string(),
        };
    }

    if norm.contains("\\appdata\\") {
        return CanIDeleteAnswer {
            path: path_str,
            name,
            risk,
            can_delete: risk != RiskLevel::Critical,
            recommended_action: if risk == RiskLevel::Critical {
                "blocked".to_string()
            } else {
                "trash".to_string()
            },
            what_is_it: "Dados de aplicativo armazenados em AppData (cache, configurações ou perfil)."
                .to_string(),
            risk_reason:
                "Atenção: pastas de cache podem ser apagadas, mas pastas de perfil/configuração resetam ajustes ou logins do programa."
                    .to_string(),
            what_happens_if_deleted:
                "Enviado para a Lixeira. Se o programa perder configurações, basta restaurar da Lixeira."
                    .to_string(),
        };
    }

    match risk {
        RiskLevel::Safe => CanIDeleteAnswer {
            path: path_str,
            name,
            risk,
            can_delete: true,
            recommended_action: "trash".to_string(),
            what_is_it: "Arquivo de cache, log ou temporário regenerável.".to_string(),
            risk_reason: "Seguro: o sistema ou aplicativo recria se precisar.".to_string(),
            what_happens_if_deleted: "Libera espaço sem afetar o funcionamento do Windows."
                .to_string(),
        },
        RiskLevel::Caution => CanIDeleteAnswer {
            path: path_str,
            name,
            risk,
            can_delete: true,
            recommended_action: "trash".to_string(),
            what_is_it: "Arquivo ou pasta de usuário ou programa instalado.".to_string(),
            risk_reason:
                "Atenção: verifique se você ainda usa este arquivo ou programa antes de remover."
                    .to_string(),
            what_happens_if_deleted:
                "Enviado para a Lixeira do Windows (recuperável até esvaziar a Lixeira)."
                    .to_string(),
        },
        RiskLevel::Critical => CanIDeleteAnswer {
            path: path_str,
            name,
            risk,
            can_delete: false,
            recommended_action: "blocked".to_string(),
            what_is_it: "Arquivo crítico de sistema ou biblioteca executável.".to_string(),
            risk_reason: "Crítico: remover bibliotecas ou drivers pode instabilizar o Windows."
                .to_string(),
            what_happens_if_deleted: "Exclusão bloqueada pelo Clearframe.".to_string(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn classifies_temp_and_shader_cache_as_safe() {
        let p1 = PathBuf::from(r"C:\Users\guilh\AppData\Local\Temp\installer_123.tmp");
        assert_eq!(classify_path(&p1), RiskLevel::Safe);

        let p2 = PathBuf::from(r"C:\Users\guilh\AppData\Local\NVIDIA\DXCache\shader.bin");
        assert_eq!(classify_path(&p2), RiskLevel::Safe);
    }

    #[test]
    fn classifies_system32_and_anticheat_as_critical() {
        let p1 = PathBuf::from(r"C:\Windows\System32\kernel32.dll");
        assert_eq!(classify_path(&p1), RiskLevel::Critical);

        let p2 = PathBuf::from(r"C:\Program Files\Riot Vanguard\vgk.sys");
        assert_eq!(classify_path(&p2), RiskLevel::Critical);
    }

    #[test]
    fn classifies_downloads_as_caution() {
        let p = PathBuf::from(r"C:\Users\guilh\Downloads\setup_game.exe");
        assert_eq!(classify_path(&p), RiskLevel::Caution);
    }
}
