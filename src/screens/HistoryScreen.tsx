import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ScrollText, FolderOpen, RefreshCw, RotateCcw, CheckCircle2, XCircle } from "lucide-react";
import { useState } from "react";
import { api } from "../lib/tauri";
import { formatDateTime } from "../lib/format";
import { RiskBadge } from "../components/RiskBadge";

export function HistoryScreen() {
  const { t } = useTranslation();
  const [msg, setMsg] = useState<string | null>(null);

  const logsQ = useQuery({
    queryKey: ["audit-logs"],
    queryFn: () => api.getAuditLogs(150),
  });

  const backupQ = useQuery({
    queryKey: ["backup-summary"],
    queryFn: api.getBackupSummary,
  });

  const handleRestoreAll = async () => {
    try {
      await api.restorePowerDefaults();
      await api.restoreVisualEffectsDefault();
      setMsg("Energia e efeitos visuais restaurados para o estado original salvo.");
      logsQ.refetch();
      backupQ.refetch();
    } catch (e) {
      setMsg(String(e));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-zinc-100">
            <ScrollText className="h-5 w-5 text-zinc-400" />
            {t("history.title")}
          </h1>
          <p className="mt-1 text-xs text-zinc-400">{t("history.subtitle")}</p>
        </div>

        <div className="flex items-center gap-2">
          {backupQ.data?.logFilePath && (
            <button
              type="button"
              onClick={() => api.openInExplorer(backupQ.data!.logFilePath)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              {t("history.openLogs")}
            </button>
          )}
          <button
            type="button"
            onClick={handleRestoreAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t("history.restoreBackups")}
          </button>
          <button
            type="button"
            onClick={() => {
              logsQ.refetch();
              backupQ.refetch();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t("history.refresh")}
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {msg}
        </div>
      )}

      {/* Backup summary pills */}
      {backupQ.data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 text-xs">
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5">
            <div className="text-zinc-400">Backup Energia</div>
            <div className="mt-1 font-semibold text-zinc-100">
              {backupQ.data.hasPowerBackup ? "Salvo" : "Original intacto"}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5">
            <div className="text-zinc-400">Backup Aparência</div>
            <div className="mt-1 font-semibold text-zinc-100">
              {backupQ.data.hasVisualsBackup ? "Salvo" : "Original intacto"}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5">
            <div className="text-zinc-400">Backup Serviços HDD</div>
            <div className="mt-1 font-semibold text-zinc-100">
              {backupQ.data.hasLaptopServicesBackup ? "Salvo" : "Original intacto"}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-3.5">
            <div className="text-zinc-400">Apps p/ Reinstalar</div>
            <div className="mt-1 font-mono font-semibold text-zinc-100">
              {backupQ.data.removedAppsCount}
            </div>
          </div>
        </div>
      )}

      {/* Audit Entries List */}
      <div className="space-y-2">
        {(logsQ.data ?? []).length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#111114]/60 p-10 text-center text-xs text-zinc-400">
            Nenhum evento registrado ainda. Faça um scan Dry-Run para ver o histórico de auditoria
            aqui.
          </div>
        ) : (
          (logsQ.data ?? []).map((entry) => (
            <div
              key={entry.id}
              className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {entry.success ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-400" />
                  )}
                  <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-[10px] uppercase text-zinc-300">
                    {entry.module}
                  </span>
                  <span className="font-semibold text-zinc-100">{entry.action}</span>
                  <RiskBadge risk={entry.risk} compact />
                  {entry.dryRun && (
                    <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                      Dry-Run
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-zinc-500">
                  {formatDateTime(entry.timestamp)}
                </span>
              </div>
              <p className="mt-1.5 text-zinc-300">{entry.details}</p>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] text-zinc-400">
                {entry.command}
              </pre>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
