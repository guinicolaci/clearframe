import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Boxes,
  RotateCcw,
  ShieldAlert,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
  X,
} from "lucide-react";
import { api } from "../lib/tauri";
import { formatDateTime } from "../lib/format";
import type { RemovableApp } from "../types/clearframe";
import { RiskBadge } from "../components/RiskBadge";
import { CommandPreview } from "../components/CommandPreview";

export function DebloatScreen() {
  const [subTab, setSubTab] = useState<"catalog" | "history">("catalog");
  const [createRestorePoint, setCreateRestorePoint] = useState(true);
  const [confirmApp, setConfirmApp] = useState<RemovableApp | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const appsQ = useQuery({
    queryKey: ["removable-apps"],
    queryFn: api.listRemovableApps,
  });

  const odQ = useQuery({
    queryKey: ["onedrive-status"],
    queryFn: api.checkOneDriveStatus,
  });

  const historyQ = useQuery({
    queryKey: ["removed-apps-history"],
    queryFn: api.listRemovedAppsHistory,
  });

  const handleConfirmRemove = async () => {
    if (!confirmApp) return;
    setBusyId(confirmApp.id);
    setError(null);
    setResultMsg(null);
    try {
      const res = await api.removeNativeApp(confirmApp.id, createRestorePoint);
      setResultMsg(
        `${res.output}${res.restorePointMessage ? ` (${res.restorePointMessage})` : ""}`
      );
      setConfirmApp(null);
      appsQ.refetch();
      odQ.refetch();
      historyQ.refetch();
    } catch (e) {
      setError(String(e));
      setConfirmApp(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleReinstall = async (recordId: string) => {
    setBusyId(recordId);
    setError(null);
    setResultMsg(null);
    try {
      const res = await api.reinstallRemovedApp(recordId);
      setResultMsg(res.output);
      appsQ.refetch();
      historyQ.refetch();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Apps Nativos do Windows (Debloat Reversível)
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Remoção apenas via métodos oficiais (<span className="font-mono">winget</span> e{" "}
            <span className="font-mono">Remove-AppxPackage</span>), com ponto de restauração e
            botão para reinstalar.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            appsQ.refetch();
            odQ.refetch();
            historyQ.refetch();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar lista
        </button>
      </div>

      {/* OneDrive Shell Folder Protection Banner */}
      {odQ.data && odQ.data.isBlocked && (
        <div className="rounded-2xl border border-rose-500/35 bg-rose-500/[0.08] p-4 text-xs text-rose-100">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div className="space-y-1.5">
              <div className="font-semibold text-rose-200">
                Proteção OneDrive ativa: pastas pessoais redirecionadas detectadas
              </div>
              <p className="leading-relaxed text-rose-100/90">{odQ.data.guidance}</p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {odQ.data.redirectedFolders.map((f) => (
                  <span
                    key={f}
                    className="rounded bg-rose-950/80 px-2 py-0.5 font-mono text-[11px] text-rose-200"
                  >
                    {f}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tabs + Restore Point Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab("catalog")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
              subTab === "catalog"
                ? "bg-zinc-800 text-zinc-100"
                : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
            }`}
          >
            <Boxes className="h-3.5 w-3.5" />
            Apps Nativos ({appsQ.data?.filter((a) => a.installed).length ?? 0} instalados)
          </button>
          <button
            type="button"
            onClick={() => setSubTab("history")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
              subTab === "history"
                ? "bg-zinc-800 text-zinc-100"
                : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Histórico e Reinstalar ({historyQ.data?.length ?? 0})
          </button>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={createRestorePoint}
            onChange={(e) => setCreateRestorePoint(e.target.checked)}
            className="h-3.5 w-3.5 accent-emerald-500"
          />
          Criar Ponto de Restauração automático antes de remover
        </label>
      </div>

      {resultMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="whitespace-pre-wrap">{resultMsg}</span>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {subTab === "catalog" && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {(appsQ.data ?? []).map((app) => (
            <div
              key={app.id}
              className={`flex flex-col justify-between rounded-2xl border p-4 ${
                app.blockedReason
                  ? "border-rose-500/30 bg-rose-500/[0.03]"
                  : "border-zinc-800/80 bg-[#111114]"
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-100">{app.name}</span>
                      <RiskBadge risk={app.risk} compact />
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                      {app.packageName}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      app.installed
                        ? "bg-zinc-800 text-zinc-200"
                        : "bg-zinc-900 text-zinc-500"
                    }`}
                  >
                    {app.installed ? "Instalado" : "Não instalado"}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-zinc-400">{app.description}</p>

                {app.warning && (
                  <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>{app.warning}</span>
                  </div>
                )}

                {app.blockedReason && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-200">
                    Remoção bloqueada: pastas pessoais estão dentro do OneDrive.
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-zinc-800/70 pt-3">
                {app.storeUrl ? (
                  <button
                    type="button"
                    onClick={() => api.openAllowedUrl(app.storeUrl!)}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Página oficial / Store
                  </button>
                ) : (
                  <span />
                )}

                {app.installed ? (
                  <button
                    type="button"
                    disabled={Boolean(app.blockedReason) || busyId === app.id}
                    onClick={() => setConfirmApp(app)}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {app.blockedReason ? "Bloqueado" : "Revisar e Remover"}
                  </button>
                ) : (
                  <span className="text-[11px] text-zinc-500">Já removido</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === "history" && (
        <div className="space-y-3">
          {(historyQ.data ?? []).length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#111114]/60 p-10 text-center text-xs text-zinc-400">
              Nenhum app foi removido pelo Clearframe ainda. Tudo que você remover aparecerá aqui
              com o botão de reinstalação.
            </div>
          ) : (
            (historyQ.data ?? []).map((rec) => (
              <div
                key={rec.id}
                className="space-y-3 rounded-2xl border border-zinc-800 bg-[#111114] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-zinc-100">{rec.name}</div>
                    <div className="text-xs text-zinc-400">
                      Removido em {formatDateTime(rec.removedAt)} · Pacote:{" "}
                      <span className="font-mono">{rec.packageName}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {rec.storeUrl && (
                      <button
                        type="button"
                        onClick={() => api.openAllowedUrl(rec.storeUrl!)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Microsoft Store
                      </button>
                    )}
                    {rec.wingetId && (
                      <button
                        type="button"
                        disabled={busyId === rec.id}
                        onClick={() => handleReinstall(rec.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {busyId === rec.id ? "Reinstalando..." : "Reinstalar via winget"}
                      </button>
                    )}
                  </div>
                </div>
                <CommandPreview
                  command={rec.reinstallCommand}
                  label="Comando oficial de reinstalação"
                />
              </div>
            ))
          )}
        </div>
      )}

      {/* Dry-Run Command Confirmation Modal */}
      {confirmApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
            <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Confirmar remoção: {confirmApp.name}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Você poderá reinstalar este app depois na aba &ldquo;Histórico e Reinstalar&rdquo;.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmApp(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 px-5 py-4 text-xs">
              {confirmApp.warning && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
                  {confirmApp.warning}
                </div>
              )}
              <CommandPreview
                command={confirmApp.removeCommand}
                label="Comando oficial de remoção"
              />
              <CommandPreview
                command={confirmApp.reinstallCommand}
                label="Como reinstalar caso mude de ideia"
              />
              <p className="text-zinc-400">
                Ponto de restauração automático:{" "}
                <strong className="text-zinc-200">
                  {createRestorePoint ? "Ativado" : "Desativado"}
                </strong>
              </p>
            </div>
            <div className="flex justify-end gap-2 border-t border-zinc-800 bg-zinc-950/60 px-5 py-3.5 text-xs">
              <button
                type="button"
                onClick={() => setConfirmApp(null)}
                className="rounded-lg border border-zinc-700 px-3.5 py-2 text-zinc-200 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyId === confirmApp.id}
                onClick={handleConfirmRemove}
                className="rounded-lg bg-rose-500 px-4 py-2 font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
              >
                {busyId === confirmApp.id ? "Removendo..." : "Confirmar remoção"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
