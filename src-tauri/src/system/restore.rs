use crate::audit::record_audit;
use crate::safety::risk::RiskLevel;
use crate::system::elevation::{is_elevated, run_powershell};

#[derive(Debug, Clone)]
pub struct RestorePointResult {
    pub created: bool,
    pub message: String,
}

/// Attempts to create an official Windows System Restore Point via `Checkpoint-Computer`.
/// Requires administrator privileges and System Protection enabled on C:.
pub fn create_restore_point(description: &str) -> RestorePointResult {
    if !is_elevated() {
        return RestorePointResult {
            created: false,
            message: "Ponto de restauração não pôde ser criado sem permissão de Administrador. Reinicie o Clearframe como Administrador para habilitar restauração automática.".to_string(),
        };
    }

    let safe_desc: String = description
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.'))
        .take(64)
        .collect();
    let cmd = format!(
        "Checkpoint-Computer -Description 'Clearframe - {safe_desc}' -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop"
    );

    match run_powershell(&cmd) {
        Ok(out) if out.status.success() => {
            record_audit(
                "restore_point",
                "create_restore_point",
                &cmd,
                RiskLevel::Safe,
                false,
                true,
                "Ponto de restauração do Windows criado com sucesso.",
                true,
            );
            RestorePointResult {
                created: true,
                message: "Ponto de restauração criado com sucesso.".to_string(),
            }
        }
        Ok(out) => {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let msg = if err.is_empty() {
                "Windows recusou criar novo ponto (limite de 1 ponto a cada 24h ou Proteção do Sistema desativada).".to_string()
            } else {
                format!("Não foi possível criar o ponto de restauração: {err}")
            };
            record_audit(
                "restore_point",
                "create_restore_point",
                &cmd,
                RiskLevel::Caution,
                false,
                false,
                &msg,
                false,
            );
            RestorePointResult {
                created: false,
                message: msg,
            }
        }
        Err(e) => RestorePointResult {
            created: false,
            message: format!("Falha ao chamar Checkpoint-Computer: {e}"),
        },
    }
}
