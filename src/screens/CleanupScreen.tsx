import { useState, useMemo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  Eraser,
  Gamepad2,
  Code2,
  Monitor,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Loader2,
  FolderOpen,
  Trash2,
} from "lucide-react";
import { api } from "../lib/tauri";
import { formatBytes } from "../lib/format";
import { useActivity } from "../context/ActivityContext";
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
  const { t } = useTranslation();
  const { setTaskRunning } = useActivity();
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

  useEffect(() => {
    setTaskRunning("cleanup", scanning || executing);
  }, [scanning, executing, setTaskRunning]);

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
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
            {t("cleanup.title")}
          </h1>
          <p className="mt-1 text-xs text-zinc-400">{t("cleanup.subtitle")}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => api.openRecycleBin()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111115] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
          >
            <Trash2 className="h-3.5 w-3.5 text-zinc-400" />
            {t("cleanup.openTrash")}
          </button>
          <button
            type="button"
            onClick={() => handleScan(includeDev)}
            disabled={scanning}
            className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-50"
          >
            {scanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Eraser className="h-3.5 w-3.5" />
            )}
            {scanning ? t("cleanup.analyzing") : t("cleanup.analyze")}
          </button>
        </div>
      </div>

      {/* Category Tabs + Dev Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-white/[0.06] bg-[#111115] p-1">
          {[
            { id: "system" as const, label: t("cleanup.tabSystem"), Icon: Monitor },
            { id: "gaming" as const, label: t("cleanup.tabGaming"), Icon: Gamepad2 },
            { id: "dev" as const, label: t("cleanup.tabDev"), Icon: Code2 },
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
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                activeTab === id
                  ? "bg-white/[0.1] text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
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
            className="h-3.5 w-3.5 accent-emerald-500"
          />
          {t("cleanup.includeDev")}
        </label>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {report && (
        <div className="space-y-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              <h3 className="text-sm font-semibold">
                Concluído: {formatBytes(report.totalFreedBytes)} liberados
              </h3>
            </div>
            <span className="font-mono text-xs text-zinc-400">
              {report.totalRemovedFiles} limpo(s) · {report.totalSkippedLocked} em uso pulado(s)
            </span>
          </div>
          <div className="space-y-1 text-xs text-zinc-300">
            {report.results.map((r) => (
              <div
                key={r.itemId}
                className="flex items-center justify-between rounded bg-zinc-950/60 px-3 py-1.5"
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

      {!plan && !scanning && (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.1] bg-[#111115]/50 px-6 py-14 text-center">
          <Eraser className="h-8 w-8 text-zinc-500" />
          <h3 className="mt-3 text-sm font-semibold text-zinc-200">{t("cleanup.emptyTitle")}</h3>
          <p className="mt-1 max-w-md text-xs text-zinc-500">{t("cleanup.emptyDesc")}</p>
        </div>
      )}

      {plan && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#111115] px-4 py-3">
            <div className="flex items-center gap-6 text-xs">
              <div>
                <div className="text-zinc-500">{t("cleanup.totalFound")}</div>
                <div className="font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                  {formatBytes(plan.totalBytes)}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">{t("cleanup.selected")}</div>
                <div className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                  {formatBytes(selectedBytes)} ({selectedItems.length} {t("cleanup.items")})
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectSafeOnly}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.08]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {t("cleanup.selectSafeOnly")}
              </button>
              <button
                type="button"
                onClick={() => setDryRunOpen(true)}
                disabled={selectedItems.length === 0}
                className="rounded-lg bg-zinc-100 px-4 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-40"
              >
                {t("cleanup.reviewAndClean")} ({formatBytes(selectedBytes)})
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {visibleItems.map((item) => {
              const blocked = item.risk === "critical" || item.action === "blocked";
              const checked = selectedIds.has(item.id) && !blocked;
              const expanded = expandedId === item.id;

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border transition ${
                    checked
                      ? "border-emerald-500/30 bg-emerald-500/[0.03]"
                      : "border-white/[0.07] bg-[#111115]"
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
                              {t("cleanup.adminBadge")}
                            </span>
                          )}
                          {item.action === "move_to_trash" && (
                            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                              {t("cleanup.trashBadge")}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                            {formatBytes(item.sizeBytes)}
                          </span>
                          <span className="font-mono text-xs text-zinc-500 tabular-nums">
                            {item.fileCount.toLocaleString()} {t("cleanup.filesUnit")}
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : item.id)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                          >
                            {item.matchedFiles.length > 0 && !expanded
                              ? `${t("cleanup.viewFiles")} (${item.matchedFiles.length})`
                              : expanded
                                ? t("cleanup.hide")
                                : t("cleanup.details")}
                            {expanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">{item.description}</p>
                      {item.warning && (
                        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-amber-300/90">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {item.warning}
                        </p>
                      )}

                      {expanded && (
                        <div className="mt-3 space-y-3 border-t border-white/[0.06] pt-3 text-xs">
                          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                            <div>
                              <span className="font-medium text-zinc-300">
                                {t("cleanup.whatIsIt")}{" "}
                              </span>
                              <span className="text-zinc-400">{item.explanation}</span>
                            </div>
                            <div>
                              <span className="font-medium text-zinc-300">
                                {t("cleanup.whatHappens")}{" "}
                              </span>
                              <span className="text-zinc-400">{item.consequence}</span>
                            </div>
                          </div>

                          {item.matchedFiles.length > 0 && (
                            <div className="rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3">
                              <div className="mb-2 flex items-center justify-between text-[11px] text-zinc-400">
                                <span className="font-medium">
                                  {t("cleanup.filesFound")} ({item.matchedFiles.length}
                                  {item.fileCount > item.matchedFiles.length
                                    ? ` / ${item.fileCount.toLocaleString()}`
                                    : ""}
                                  )
                                </span>
                                <span>{t("cleanup.size")}</span>
                              </div>
                              <div className="max-h-48 space-y-1 overflow-y-auto">
                                {item.matchedFiles.map((f) => (
                                  <div
                                    key={f.path}
                                    className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-white/[0.04]"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate font-mono text-[11px] text-zinc-200">
                                        {f.name}
                                      </div>
                                      <div className="truncate font-mono text-[10px] text-zinc-500">
                                        {f.path}
                                      </div>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-2.5">
                                      <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
                                        {formatBytes(f.sizeBytes)}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => api.openInExplorer(f.path)}
                                        title="Mostrar no Explorer"
                                        className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                                      >
                                        <FolderOpen className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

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
