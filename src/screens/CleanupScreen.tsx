import { useState, useMemo } from "react";
import {
  Sparkles,
  Gamepad2,
  Code2,
  Monitor,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import { api } from "../lib/tauri";
import { formatBytes } from "../lib/format";
import type {
  CleanupCategory,
  CleanupExecutionReport,
  CleanupPlan,
} from "../types/clearframe";
import { RiskBadge } from "../components/RiskBadge";
import { CommandPreview } from "../components/CommandPreview";
import { DryRunModal } from "../components/DryRunModal";

type TabId = "system" | "gaming" | "dev";

const TAB_CATEGORIES: Record<TabId, CleanupCategory[]> = {
  system: ["system"],
  gaming: ["gaming_gpu", "launchers", "crash_dumps"],
  dev: ["dev"],
};

export function CleanupScreen() {
  const [activeTab, setActiveTab] = useState<TabId>("system");
  const [includeDev, setIncludeDev] = useState(false);
  const [plan, setPlan] = useState<CleanupPlan | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [dryRunOpen, setDryRunOpen] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [report, setReport] = useState<CleanupExecutionReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleScan = async (withDev = includeDev) => {
    setScanning(true);
    setError(null);
    setReport(null);
    try {
      const result = await api.scanCleanup([], withDev);
      setPlan(result);
      const defaults = new Set(
        result.items
          .filter((i) => i.defaultSelected && i.risk !== "critical" && i.sizeBytes > 0)
          .map((i) => i.id)
      );
      setSelectedIds(defaults);
    } catch (e) {
      setError(String(e));
    } finally {
      setScanning(false);
    }
  };

  const visibleItems = useMemo(() => {
    if (!plan) return [];
    const allowed = TAB_CATEGORIES[activeTab];
    return plan.items.filter((i) => allowed.includes(i.category));
  }, [plan, activeTab]);

  const selectedItems = useMemo(() => {
    if (!plan) return [];
    return plan.items.filter((i) => selectedIds.has(i.id) && i.risk !== "critical");
  }, [plan, selectedIds]);

  const selectedBytes = selectedItems.reduce((acc, i) => acc + i.sizeBytes, 0);

  const toggleItem = (id: string, disabled: boolean) => {
    if (disabled) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectSafeOnly = () => {
    if (!plan) return;
    setSelectedIds(
      new Set(
        plan.items
          .filter((i) => i.risk === "safe" && i.sizeBytes > 0 && i.action !== "blocked")
          .map((i) => i.id)
      )
    );
  };

  const handleConfirmExecute = async () => {
    if (!plan || selectedItems.length === 0) return;
    setExecuting(true);
    setError(null);
    try {
      const res = await api.executeCleanupPlan(
        plan.planId,
        selectedItems.map((i) => i.id)
      );
      setReport(res);
      setDryRunOpen(false);
      // Invalidate spent plan so user must re-scan before next run
      setPlan(null);
      setSelectedIds(new Set());
    } catch (e) {
      setError(String(e));
      setDryRunOpen(false);
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Limpeza Segura
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Caches temporários, shaders de GPU, sobras de launchers e crash dumps — sempre com
            Dry-Run antes de apagar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleScan(includeDev)}
            disabled={scanning}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {scanning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {scanning ? "Escaneando..." : "Escanear (Dry-Run)"}
          </button>
        </div>
      </div>

      {/* Category Tabs + Dev Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          {[
            { id: "system" as const, label: "Sistema", Icon: Monitor },
            { id: "gaming" as const, label: "Jogos e GPU", Icon: Gamepad2 },
            { id: "dev" as const, label: "Dev (opcional)", Icon: Code2 },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setActiveTab(id);
                if (id === "dev" && !includeDev) {
                  setIncludeDev(true);
                  handleScan(true);
                }
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                activeTab === id
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
          <input
            type="checkbox"
            checked={includeDev}
            onChange={(e) => {
              const checked = e.target.checked;
              setIncludeDev(checked);
              if (plan) handleScan(checked);
            }}
            className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
          />
          Incluir caches de Dev (npm, pip, VS Code)
        </label>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Execution Report */}
      {report && (
        <div className="space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-emerald-300">
              <CheckCircle2 className="h-5 w-5" />
              <h3 className="text-sm font-semibold">
                Limpeza concluída: {formatBytes(report.totalFreedBytes)} liberados
              </h3>
            </div>
            <span className="font-mono text-xs text-zinc-300">
              {report.totalRemovedFiles} arquivo(s) limpo(s) · {report.totalSkippedLocked} em uso
              pulado(s)
            </span>
          </div>
          <div className="space-y-1.5 text-xs text-zinc-300">
            {report.results.map((r) => (
              <div
                key={r.itemId}
                className="flex items-center justify-between rounded-lg bg-zinc-950/60 px-3 py-2"
              >
                <span>
                  <strong className="text-zinc-100">{r.name}</strong> — {r.message}
                </span>
                <span className="font-mono text-emerald-300 tabular-nums">
                  {formatBytes(r.freedBytes)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty state before scan */}
      {!plan && !scanning && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-[#111114]/60 px-6 py-14 text-center">
          <ShieldCheck className="h-10 w-10 text-emerald-400/80" />
          <h3 className="mt-3 text-base font-semibold text-zinc-100">
            Pronto para simular uma limpeza segura
          </h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
            O escaneamento apenas mede o espaço recuperável e classifica cada item por risco
            (🟢 Seguro, 🟡 Atenção, 🔴 Crítico). Nenhum arquivo é tocado até você revisar e
            confirmar.
          </p>
          <button
            type="button"
            onClick={() => handleScan(includeDev)}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Sparkles className="h-4 w-4" />
            Iniciar Scan Dry-Run
          </button>
        </div>
      )}

      {/* Scan Plan Results */}
      {plan && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-[#111114] p-4">
            <div className="flex flex-wrap items-center gap-5 text-xs">
              <div>
                <div className="text-zinc-400">Total encontrado</div>
                <div className="font-mono text-base font-semibold text-zinc-100 tabular-nums">
                  {formatBytes(plan.totalBytes)}
                </div>
              </div>
              <div>
                <div className="text-zinc-400">Selecionado</div>
                <div className="font-mono text-base font-semibold text-emerald-400 tabular-nums">
                  {formatBytes(selectedBytes)} ({selectedItems.length} itens)
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={selectSafeOnly}
                className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20"
              >
                Perfil &ldquo;Limpeza Segura&rdquo; (só 🟢)
              </button>
              <button
                type="button"
                onClick={() => setDryRunOpen(true)}
                disabled={selectedItems.length === 0}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-40"
              >
                Revisar Dry-Run ({formatBytes(selectedBytes)})
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {visibleItems.map((item) => {
              const blocked = item.risk === "critical" || item.action === "blocked";
              const checked = selectedIds.has(item.id) && !blocked;
              const expanded = expandedId === item.id;

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border transition ${
                    checked
                      ? "border-emerald-500/35 bg-emerald-500/[0.03]"
                      : "border-zinc-800/80 bg-[#111114]"
                  }`}
                >
                  <div className="flex items-start gap-3 p-4">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={blocked || item.sizeBytes === 0}
                      onChange={() => toggleItem(item.id, blocked || item.sizeBytes === 0)}
                      className="mt-1 h-4 w-4 cursor-pointer rounded border-zinc-700 bg-zinc-900 accent-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-zinc-100">{item.name}</span>
                          <RiskBadge risk={item.risk} compact />
                          {item.requiresAdmin && (
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                              Requer Admin
                            </span>
                          )}
                          {item.action === "move_to_trash" && (
                            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                              Vai para Lixeira
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                            {formatBytes(item.sizeBytes)}
                          </span>
                          <span className="font-mono text-xs text-zinc-500 tabular-nums">
                            {item.fileCount.toLocaleString("pt-BR")} arq.
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : item.id)}
                            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                          >
                            {expanded ? (
                              <ChevronUp className="h-4 w-4" />
                            ) : (
                              <ChevronDown className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">{item.description}</p>
                      {item.warning && (
                        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {item.warning}
                        </p>
                      )}

                      {expanded && (
                        <div className="mt-3 space-y-2.5 border-t border-zinc-800/80 pt-3 text-xs">
                          <div>
                            <span className="font-semibold text-zinc-300">O que é: </span>
                            <span className="text-zinc-400">{item.explanation}</span>
                          </div>
                          <div>
                            <span className="font-semibold text-zinc-300">O que acontece: </span>
                            <span className="text-zinc-400">{item.consequence}</span>
                          </div>
                          <CommandPreview command={item.commandPreview} />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <DryRunModal
        open={dryRunOpen}
        planId={plan?.planId ?? ""}
        items={selectedItems}
        executing={executing}
        onCancel={() => setDryRunOpen(false)}
        onConfirm={handleConfirmExecute}
      />
    </div>
  );
}
