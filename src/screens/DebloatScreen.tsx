import { useEffect, useState } from "react";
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
import { useActivity } from "../context/ActivityContext";
import type { RemovableApp } from "../types/clearframe";
import { RiskBadge } from "../components/RiskBadge";
import { CommandPreview } from "../components/CommandPreview";

export function DebloatScreen() {
  const { setTaskRunning } = useActivity();
  const [subTab, setSubTab] = useState<"catalog" | "history">("catalog");
  const [createRestorePoint, setCreateRestorePoint] = useState(true);
  const [confirmApp, setConfirmApp] = useState<{ app: RemovableApp; force: boolean } | null>(null);
  const [acknowledgeForceRisk, setAcknowledgeForceRisk] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTaskRunning("debloat", busyId !== null);
  }, [busyId, setTaskRunning]);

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
    if (confirmApp.force && !acknowledgeForceRisk) return;
    setBusyId(confirmApp.app.id);
    setError(null);
    setResultMsg(null);
    try {
      const res = await api.removeNativeApp(
        confirmApp.app.id,
        createRestorePoint,
        confirmApp.force
      );
      setResultMsg(
        `${res.output}${res.restorePointMessage ? ` (${res.restorePointMessage})` : ""}`
      );
      setConfirmApp(null);
      setAcknowledgeForceRisk(false);
      appsQ.refetch();
      odQ.refetch();
      historyQ.refetch();
    } catch (e) {
      setError(String(e));
      setConfirmApp(null);
      setAcknowledgeForceRisk(false);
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

  const oneDriveApp = appsQ.data?.find((a) => a.id === "onedrive");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
            Aplicativos Nativos do Windows
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Remoção via métodos oficiais (<span className="font-mono">winget</span> e{" "}
            <span className="font-mono">Remove-AppxPackage</span>), com histórico para reinstalar.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            appsQ.refetch();
            odQ.refetch();
            historyQ.refetch();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111115] px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar
        </button>
      </div>

      {/* OneDrive Shell Folder Warning with explicit "Desinstalar mesmo assim" option */}
      {odQ.data && odQ.data.isBlocked && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4 text-xs text-amber-100">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="space-y-1.5">
                <div className="font-semibold text-amber-200">
                  Atenção ao OneDrive: pastas pessoais redirecionadas detectadas
                </div>
                <p className="leading-relaxed text-amber-100/85">{odQ.data.guidance}</p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {odQ.data.redirectedFolders.map((f) => (
                    <span
                      key={f}
                      className="rounded bg-black/40 px-2 py-0.5 font-mono text-[11px] text-amber-200"
                    >
                      {f}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {oneDriveApp?.installed && (
              <button
                type="button"
                onClick={() => {
                  setAcknowledgeForceRisk(false);
                  setConfirmApp({ app: oneDriveApp, force: true });
                }}
                className="shrink-0 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25"
              >
                Desinstalar mesmo assim
              </button>
            )}
          </div>
        </div>
      )}

      {/* Tabs + Restore Point Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-white/[0.06] bg-[#111115] p-1">
          <button
            type="button"
            onClick={() => setSubTab("catalog")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              subTab === "catalog"
                ? "bg-white/[0.1] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Boxes className="h-3.5 w-3.5" />
            Instalados ({appsQ.data?.filter((a) => a.installed).length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("history")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              subTab === "history"
                ? "bg-white/[0.1] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Histórico e Reinstalar ({historyQ.data?.length ?? 0})
          </button>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
          <input
            type="checkbox"
            checked={createRestorePoint}
            onChange={(e) => setCreateRestorePoint(e.target.checked)}
            className="h-3.5 w-3.5 accent-emerald-500"
          />
          Criar Ponto de Restauração antes de remover
        </label>
      </div>

      {resultMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.07] p-3.5 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="whitespace-pre-wrap">{resultMsg}</span>
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {subTab === "catalog" && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {(appsQ.data ?? []).map((app) => (
            <div
              key={app.id}
              className={`flex flex-col justify-between rounded-xl border p-4 ${
                app.blockedReason
                  ? "border-amber-500/25 bg-amber-500/[0.02]"
                  : "border-white/[0.07] bg-[#111115]"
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
                    className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                      app.installed ? "bg-zinc-800 text-zinc-200" : "bg-zinc-900 text-zinc-500"
                    }`}
                  >
                    {app.installed ? "Instalado" : "Não instalado"}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-zinc-400">{app.description}</p>

                {app.warning && (
                  <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/[0.06] p-2.5 text-[11px] text-amber-200/90">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>{app.warning}</span>
                  </div>
                )}

                {app.blockedReason && (
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.08] p-2.5 text-[11px] text-amber-200">
                    Pastas pessoais estão redirecionadas para o OneDrive. Desative o backup antes ou
                    use &ldquo;Desinstalar mesmo assim&rdquo;.
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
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
                  app.blockedReason ? (
                    <button
                      type="button"
                      disabled={busyId === app.id}
                      onClick={() => {
                        setAcknowledgeForceRisk(false);
                        setConfirmApp({ app, force: true });
                      }}
                      className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-40"
                    >
                      Desinstalar mesmo assim
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === app.id}
                      onClick={() => {
                        setAcknowledgeForceRisk(false);
                        setConfirmApp({ app, force: false });
                      }}
                      className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-rose-500/15 hover:border-rose-500/35 hover:text-rose-200 disabled:opacity-40"
                    >
                      Revisar e Remover
                    </button>
                  )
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
            <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#111115]/50 p-10 text-center text-xs text-zinc-400">
              Nenhum app foi removido ainda. Tudo que você remover aparecerá aqui com opção de
              reinstalação.
            </div>
          ) : (
            (historyQ.data ?? []).map((rec) => (
              <div
                key={rec.id}
                className="space-y-3 rounded-xl border border-white/[0.07] bg-[#111115] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-zinc-100">{rec.name}</div>
                    <div className="text-xs text-zinc-400">
                      Removido em {formatDateTime(rec.removedAt)} ·{" "}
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
                        className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-50"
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

      {/* Confirmation Modal */}
      {confirmApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl overflow-hidden rounded-xl border border-zinc-800 bg-[#111115] shadow-2xl">
            <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  {confirmApp.force
                    ? `Desinstalar mesmo assim: ${confirmApp.app.name}`
                    : `Confirmar remoção: ${confirmApp.app.name}`}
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
              {confirmApp.force && (
                <div className="space-y-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-rose-100">
                  <div className="font-semibold text-rose-200">
                    Aviso de risco — pastas redirecionadas detectadas
                  </div>
                  <p className="leading-relaxed">
                    Arquivos que existem apenas na nuvem (sem cópia local) deixarão de sincronizar,
                    e atalhos que apontam para a pasta OneDrive podem precisar ser ajustados.
                  </p>
                  <label className="flex cursor-pointer items-center gap-2 pt-1 font-medium text-rose-100">
                    <input
                      type="checkbox"
                      checked={acknowledgeForceRisk}
                      onChange={(e) => setAcknowledgeForceRisk(e.target.checked)}
                      className="h-3.5 w-3.5 accent-rose-500"
                    />
                    Entendo o risco e quero desinstalar o OneDrive mesmo assim
                  </label>
                </div>
              )}

              {confirmApp.app.warning && !confirmApp.force && (
                <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.08] p-3 text-amber-200">
                  {confirmApp.app.warning}
                </div>
              )}

              <CommandPreview
                command={confirmApp.app.removeCommand}
                label="Comando oficial de remoção"
              />
              <CommandPreview
                command={confirmApp.app.reinstallCommand}
                label="Como reinstalar caso mude de ideia"
              />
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
                disabled={
                  busyId === confirmApp.app.id || (confirmApp.force && !acknowledgeForceRisk)
                }
                onClick={handleConfirmRemove}
                className="rounded-lg bg-rose-500 px-4 py-2 font-semibold text-white hover:bg-rose-400 disabled:opacity-40"
              >
                {busyId === confirmApp.app.id
                  ? "Removendo..."
                  : confirmApp.force
                    ? "Desinstalar mesmo assim"
                    : "Confirmar remoção"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
