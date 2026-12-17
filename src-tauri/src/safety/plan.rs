use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use thiserror::Error;

use super::risk::RiskLevel;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CleanupCategory {
    System,
    GamingGpu,
    Launchers,
    CrashDumps,
    Dev,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CleanupActionKind {
    DeletePermanent,
    MoveToTrash,
    EmptyRecycleBin,
    Blocked,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchedFile {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupTargetItem {
    pub id: String,
    pub name: string_type::Str,
    pub category: CleanupCategory,
    pub description: String,
    pub explanation: String,
    pub consequence: String,
    pub paths: Vec<String>,
    pub matched_files: Vec<MatchedFile>,
    pub size_bytes: u64,
    pub file_count: u64,
    pub risk: RiskLevel,
    pub action: CleanupActionKind,
    pub default_selected: bool,
    pub requires_admin: bool,
    pub reversible: bool,
    pub warning: Option<String>,
    pub command_preview: String,
}

mod string_type {
    pub type Str = String;
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupPlan {
    pub plan_id: String,
    pub created_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    pub dry_run: bool,
    pub total_bytes: u64,
    pub safe_bytes: u64,
    pub caution_bytes: u64,
    pub items: Vec<CleanupTargetItem>,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum PlanError {
    #[error("Plano Dry-Run não encontrado ou já utilizado. Execute um novo scan.")]
    NotFound,
    #[error("Plano Dry-Run expirado (validade de 15 minutos). Execute um novo scan.")]
    Expired,
    #[error("Item '{0}' não pertence ao plano validado.")]
    UnknownItem(String),
    #[error("Item '{0}' está classificado como Crítico/Bloqueado e não pode ser executado.")]
    BlockedItem(String),
    #[error("Nenhum item selecionado para execução.")]
    EmptySelection,
}

/// Validates user item selection against an issued Dry-Run plan.
pub fn resolve_selected_items(
    plan: &CleanupPlan,
    selected_ids: &[String],
    now: DateTime<Utc>,
) -> Result<Vec<CleanupTargetItem>, PlanError> {
    if now > plan.expires_at {
        return Err(PlanError::Expired);
    }
    if selected_ids.is_empty() {
        return Err(PlanError::EmptySelection);
    }

    let mut seen = HashSet::new();
    let mut resolved = Vec::new();

    for id in selected_ids {
        if !seen.insert(id) {
            continue;
        }
        let item = plan
            .items
            .iter()
            .find(|i| &i.id == id)
            .ok_or_else(|| PlanError::UnknownItem(id.clone()))?;

        if item.risk == RiskLevel::Critical || item.action == CleanupActionKind::Blocked {
            return Err(PlanError::BlockedItem(item.name.clone()));
        }
        resolved.push(item.clone());
    }

    Ok(resolved)
}

type BeforeGameEntry = (DateTime<Utc>, HashSet<u32>);

#[derive(Default)]
pub struct PlanStore {
    cleanup_plans: Mutex<HashMap<String, CleanupPlan>>,
    disk_nodes: Mutex<HashMap<String, HashMap<String, String>>>,
    before_game_plans: Mutex<HashMap<String, BeforeGameEntry>>,
}

impl PlanStore {
    pub fn insert_cleanup_plan(&self, plan: CleanupPlan) {
        if let Ok(mut map) = self.cleanup_plans.lock() {
            let now = Utc::now();
            map.retain(|_, p| p.expires_at > now);
            map.insert(plan.plan_id.clone(), plan);
        }
    }

    pub fn take_and_validate_cleanup_plan(
        &self,
        plan_id: &str,
        selected_ids: &[String],
    ) -> Result<(CleanupPlan, Vec<CleanupTargetItem>), PlanError> {
        let mut map = self
            .cleanup_plans
            .lock()
            .map_err(|_| PlanError::NotFound)?;
        let plan = map.remove(plan_id).ok_or(PlanError::NotFound)?;
        let selected = resolve_selected_items(&plan, selected_ids, Utc::now())?;
        Ok((plan, selected))
    }

    pub fn register_disk_scan_nodes(&self, scan_id: String, nodes: HashMap<String, String>) {
        if let Ok(mut map) = self.disk_nodes.lock() {
            if map.len() > 5 {
                map.clear();
            }
            map.insert(scan_id, nodes);
        }
    }

    pub fn resolve_disk_node(&self, scan_id: &str, node_id: &str) -> Option<String> {
        self.disk_nodes
            .lock()
            .ok()
            .and_then(|map| map.get(scan_id).and_then(|n| n.get(node_id).cloned()))
    }

    pub fn register_before_game_plan(&self, plan_id: String, allowed_pids: HashSet<u32>) {
        if let Ok(mut map) = self.before_game_plans.lock() {
            let now = Utc::now();
            map.retain(|_, (exp, _)| *exp > now);
            map.insert(plan_id, (now + Duration::minutes(10), allowed_pids));
        }
    }

    pub fn take_before_game_plan(&self, plan_id: &str) -> Result<HashSet<u32>, PlanError> {
        let mut map = self
            .before_game_plans
            .lock()
            .map_err(|_| PlanError::NotFound)?;
        let (exp, pids) = map.remove(plan_id).ok_or(PlanError::NotFound)?;
        if Utc::now() > exp {
            return Err(PlanError::Expired);
        }
        Ok(pids)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_plan(expires_in_minutes: i64) -> CleanupPlan {
        let now = Utc::now();
        CleanupPlan {
            plan_id: "plan-1".into(),
            created_at: now,
            expires_at: now + Duration::minutes(expires_in_minutes),
            dry_run: true,
            total_bytes: 1000,
            safe_bytes: 500,
            caution_bytes: 500,
            items: vec![
                CleanupTargetItem {
                    id: "temp".into(),
                    name: "Temp".into(),
                    category: CleanupCategory::System,
                    description: "".into(),
                    explanation: "".into(),
                    consequence: "".into(),
                    paths: vec![],
                    matched_files: vec![],
                    size_bytes: 500,
                    file_count: 5,
                    risk: RiskLevel::Safe,
                    action: CleanupActionKind::DeletePermanent,
                    default_selected: true,
                    requires_admin: false,
                    reversible: false,
                    warning: None,
                    command_preview: "".into(),
                },
                CleanupTargetItem {
                    id: "crit".into(),
                    name: "System32".into(),
                    category: CleanupCategory::System,
                    description: "".into(),
                    explanation: "".into(),
                    consequence: "".into(),
                    paths: vec![],
                    matched_files: vec![],
                    size_bytes: 500,
                    file_count: 1,
                    risk: RiskLevel::Critical,
                    action: CleanupActionKind::Blocked,
                    default_selected: false,
                    requires_admin: true,
                    reversible: false,
                    warning: None,
                    command_preview: "".into(),
                },
            ],
        }
    }

    #[test]
    fn accepts_valid_safe_selection() {
        let plan = sample_plan(15);
        let res = resolve_selected_items(&plan, &["temp".into()], Utc::now()).unwrap();
        assert_eq!(res.len(), 1);
        assert_eq!(res[0].id, "temp");
    }

    #[test]
    fn rejects_expired_plan() {
        let plan = sample_plan(-1);
        let err = resolve_selected_items(&plan, &["temp".into()], Utc::now()).unwrap_err();
        assert_eq!(err, PlanError::Expired);
    }

    #[test]
    fn rejects_critical_or_unknown_item() {
        let plan = sample_plan(15);
        let err1 = resolve_selected_items(&plan, &["crit".into()], Utc::now()).unwrap_err();
        assert!(matches!(err1, PlanError::BlockedItem(_)));

        let err2 = resolve_selected_items(&plan, &["injected".into()], Utc::now()).unwrap_err();
        assert!(matches!(err2, PlanError::UnknownItem(_)));
    }
}
