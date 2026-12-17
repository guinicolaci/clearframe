import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Cpu,
  HardDrive,
  MemoryStick,
  Eraser,
  Stethoscope,
  AlertTriangle,
  RefreshCw,
  Shield,
  X,
  CheckCircle2,
} from "lucide-react";
import { api } from "../lib/tauri";
import { formatBytes, formatPercent } from "../lib/format";
import type { BeforeGamePlan } from "../types/clearframe";
import { RiskBadge } from "../components/RiskBadge";

export type ScreenId =
  | "dashboard"
  | "cleanup"
  | "disk"
  | "startup"
  | "debloat"
  | "power"
  | "laptop"
  | "history";

interface DashboardScreenProps {
  onNavigate: (screen: ScreenId) => void;
}

export function DashboardScreen({ onNavigate }: DashboardScreenProps) {
  const { data, isFetching, refetch, error } = useQuery({
    queryKey: ["system-overview"],
    queryFn: api.getSystemOverview,
    staleTime: 30_000,
  });

  // Real-time lightweight CPU & RAM telemetry every 1.5s
  const liveQ = useQuery({
    queryKey: ["live-metrics"],
    queryFn: api.getLiveMetrics,
    refetchInterval: 1500,
  });

  const [ramPlan, setRamPlan] = useState<BeforeGamePlan | null>(null);
  const [ramFilter, setRamFilter] = useState<"all" | "safe">("all");
  const [selectedPids, setSelectedPids] = useState<Set<number>>(new Set());
  const [closingRam, setClosingRam] = useState(false);
  const [ramFeedback, setRamFeedback] = useState<string | null>(null);

  const cpuPct = liveQ.data?.cpuUsagePercent ?? data?.cpuUsagePercent ?? 0;
  const ramUsed = liveQ.data?.ramUsedBytes ?? data?.ramUsedBytes ?? 0;
  const ramTotal = liveQ.data?.ramTotalBytes ?? data?.ramTotalBytes ?? 0;
  const ramPct = liveQ.data?.ramUsagePercent ?? data?.ramUsagePercent ?? 0;

  const handleRequestAdmin = async () => {
    try {
      await api.relaunchAsAdmin(
        "Permite limpar C:\\Windows\\Temp, executar TRIM/sfc/DISM e criar pontos de restauração."
      );
    } catch {
      // User cancelled UAC
    }
  };

  const handleOpenFreeRam = async () => {
    setRamFeedback(null);
    try {
      const plan = await api.createBeforeGamePlan([]);
      setRamPlan(plan);
      // Start with nothing auto-selected so the user explicitly chooses which apps to close
      setSelectedPids(new Set());
    } catch (e) {
      setRamFeedback(String(e));
    }
  };

  const handleConfirmFreeRam = async () => {
    if (!ramPlan || selectedPids.size === 0) return;
    setClosingRam(true);
    try {
      const res = await api.executeBeforeGamePlan(ramPlan.planId, Array.from(selectedPids));
      setRamFeedback(
        `${res.closedCount} aplicativo(s) encerrado(s), aproximadamente ${formatBytes(
          res.freedBytes
        )} de RAM liberados.`
      );
      setRamPlan(null);
      liveQ.refetch();
    } catch (e) {
      setRamFeedback(String(e));
    } finally {
      setClosingRam(false);
    }
  };

  const selectedRamBytes =
    ramPlan?.processes
      .filter((p) => selectedPids.has(p.pid))
      .reduce((acc, p) => acc + p.memoryBytes, 0) ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100">Visão Geral</h1>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[11px] text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Tempo real
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            {data ? `${data.hostname} · ${data.osVersion}` : "Carregando informações do sistema..."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {data && !data.isAdmin && (
            <button
              type="button"
              onClick={handleRequestAdmin}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/[0.08] px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/15"
            >
              <Shield className="h-3.5 w-3.5" />
              Reiniciar como Admin
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenFreeRam}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/[0.1]"
          >
            <MemoryStick className="h-3.5 w-3.5 text-emerald-400" />
            Liberar RAM
          </button>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111115] px-2.5 py-1.5 text-xs text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          Erro ao coletar métricas: {String(error)}
        </div>
      )}

      {ramFeedback && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.07] px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {ramFeedback}
        </div>
      )}

      {/* Live Telemetry Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-white/[0.07] bg-[#111115] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Cpu className="h-3.5 w-3.5 text-zinc-400" />
              Processador
            </span>
            <span className="font-mono text-sm font-semibold text-zinc-100 tabular-nums">
              {cpuPct.toFixed(0)}%
            </span>
          </div>
          <div className="mt-2 truncate text-xs font-medium text-zinc-200" title={data?.cpuName}>
            {data?.cpuName ?? "Carregando..."}
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-sky-400 transition-all duration-500"
              style={{ width: `${Math.min(100, cpuPct)}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] text-zinc-500">
            {data ? `${data.cpuCores} threads` : ""}
            {liveQ.data ? ` · ${liveQ.data.processCount} processos` : ""}
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#111115] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <MemoryStick className="h-3.5 w-3.5 text-zinc-400" />
              Memória RAM
            </span>
            <span className="font-mono text-sm font-semibold text-zinc-100 tabular-nums">
              {formatPercent(ramPct, 0)}
            </span>
          </div>
          <div className="mt-2 font-mono text-xs font-medium text-zinc-200 tabular-nums">
            {ramTotal > 0 ? `${formatBytes(ramUsed)} / ${formatBytes(ramTotal)}` : "Carregando..."}
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                ramPct > 85 ? "bg-amber-400" : "bg-emerald-400"
              }`}
              style={{ width: `${Math.min(100, ramPct)}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px]">
            {ramTotal > 0 && ramTotal <= 8.5 * 1024 * 1024 * 1024 ? (
              <span className="inline-flex items-center gap-1 text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                RAM limitada (≤ 8 GB)
              </span>
            ) : (
              <span className="text-zinc-500">
                Livre: {formatBytes(Math.max(0, ramTotal - ramUsed))}
              </span>
            )}
            <button
              type="button"
              onClick={handleOpenFreeRam}
              className="text-emerald-400 hover:text-emerald-300"
            >
              Escolher apps →
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#111115] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Eraser className="h-3.5 w-3.5 text-zinc-400" />
              Caches temporários
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                data?.isAdmin
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-zinc-800 text-zinc-400"
              }`}
            >
              {data?.isAdmin ? "Admin" : "Usuário"}
            </span>
          </div>
          <div className="mt-2 font-mono text-lg font-semibold text-zinc-100 tabular-nums">
            {data ? formatBytes(data.reclaimableEstimateBytes) : "—"}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">
            Estimativa em temporários, shaders e crash dumps.
          </p>
          <button
            type="button"
            onClick={() => onNavigate("cleanup")}
            className="mt-2.5 text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            Revisar limpeza →
          </button>
        </div>
      </div>

      {/* Disks Section */}
      <div className="rounded-xl border border-white/[0.07] bg-[#111115] p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Armazenamento</h2>
            <p className="text-xs text-zinc-500">
              Unidades locais detectadas e espaço disponível.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("disk")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.08]"
          >
            <HardDrive className="h-3.5 w-3.5 text-zinc-400" />
            Abrir Mapa de Disco
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {(data?.disks ?? []).map((disk) => {
            const usedPct = 100 - disk.freePercent;
            const lowSpace = disk.freePercent < 15;
            return (
              <div
                key={disk.mountPoint}
                className={`rounded-lg border p-3.5 ${
                  lowSpace
                    ? "border-amber-500/30 bg-amber-500/[0.04]"
                    : "border-white/[0.06] bg-[#0c0c0f]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-zinc-100">
                      {disk.mountPoint}
                    </span>
                    {disk.name && <span className="text-xs text-zinc-400">{disk.name}</span>}
                    {disk.isSsd !== null && (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                        {disk.isSsd ? "SSD" : "HDD"}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-xs text-zinc-300 tabular-nums">
                    {formatBytes(disk.availableBytes)} livres ({disk.freePercent.toFixed(1)}%)
                  </span>
                </div>
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className={`h-full rounded-full ${lowSpace ? "bg-amber-400" : "bg-zinc-300"}`}
                    style={{ width: `${Math.min(100, usedPct)}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
                  <span>
                    {formatBytes(disk.usedBytes)} / {formatBytes(disk.totalBytes)} ({disk.fileSystem}
                    )
                  </span>
                  {lowSpace && <span className="text-amber-300">Abaixo de 15% livres</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Shortcuts */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate("cleanup")}
          className="rounded-xl border border-white/[0.07] bg-[#111115] p-4 text-left transition hover:border-white/[0.14]"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <Eraser className="h-4 w-4 text-zinc-400" />
            Limpeza de Caches
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Temporários, shaders DirectX/NVIDIA/AMD, logs de launchers e instaladores antigos.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("disk")}
          className="rounded-xl border border-white/[0.07] bg-[#111115] p-4 text-left transition hover:border-white/[0.14]"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <HardDrive className="h-4 w-4 text-zinc-400" />
            Mapa de Disco
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Visualize o tamanho real de todas as pastas em blocos proporcionais.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("laptop")}
          className="rounded-xl border border-white/[0.07] bg-[#111115] p-4 text-left transition hover:border-white/[0.14]"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <Stethoscope className="h-4 w-4 text-zinc-400" />
            Diagnóstico
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Gargalos de disco/RAM/temperatura, TRIM em SSD, bateria e sfc/DISM.
          </p>
        </button>
      </div>

      {/* Selective Free RAM Modal */}
      {ramPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-[#111115] shadow-2xl">
            <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Liberar RAM — escolha o que fechar
                </h3>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Cada processo mostra o nível de segurança e a origem (Windows, navegador,
                  periférico ou app de terceiros). Processos críticos do sistema e anti-cheats são
                  ocultados e bloqueados.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRamPlan(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-between border-b border-white/[0.06] bg-zinc-950/40 px-5 py-2.5 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRamFilter("all")}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    ramFilter === "all"
                      ? "bg-white/[0.1] text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Todos ({ramPlan.processes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRamFilter("safe")}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    ramFilter === "safe"
                      ? "bg-white/[0.1] text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Apenas Seguros (
                  {ramPlan.processes.filter((p) => p.risk === "safe").length})
                </button>
              </div>
              <span className="text-[11px] text-zinc-500">
                Nada é marcado automaticamente
              </span>
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto px-5 py-4">
              {ramPlan.processes.filter((p) => ramFilter === "all" || p.risk === "safe").length ===
              0 ? (
                <p className="text-xs text-zinc-400">
                  Nenhum processo elegível encontrado neste filtro agora.
                </p>
              ) : (
                ramPlan.processes
                  .filter((p) => ramFilter === "all" || p.risk === "safe")
                  .map((p) => {
                    const checked = selectedPids.has(p.pid);
                    return (
                      <label
                        key={p.pid}
                        className={`flex cursor-pointer items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs transition ${
                          checked
                            ? "border-emerald-500/35 bg-emerald-500/[0.06]"
                            : "border-zinc-800/80 bg-zinc-950/60 hover:bg-zinc-900/60"
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedPids((prev) => {
                                const next = new Set(prev);
                                if (next.has(p.pid)) next.delete(p.pid);
                                else next.add(p.pid);
                                return next;
                              })
                            }
                            className="mt-0.5 accent-emerald-500"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-medium text-zinc-100">{p.name}</span>
                              <RiskBadge risk={p.risk} compact />
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                  p.isWindowsComponent
                                    ? "border border-sky-500/25 bg-sky-500/10 text-sky-300"
                                    : "bg-zinc-800/90 text-zinc-300"
                                }`}
                              >
                                Origem: {p.sourceLabel}
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-zinc-400">{p.explanation}</div>
                            {p.exePath && (
                              <div
                                className="mt-0.5 truncate font-mono text-[10px] text-zinc-500"
                                title={p.exePath}
                              >
                                {p.exePath}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-zinc-200 tabular-nums">
                          {formatBytes(p.memoryBytes)}
                        </span>
                      </label>
                    );
                  })
              )}
            </div>
            <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/60 px-5 py-3.5 text-xs">
              <span className="text-zinc-400">
                Selecionados: {selectedPids.size} ({formatBytes(selectedRamBytes)})
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRamPlan(null)}
                  className="rounded-lg border border-zinc-700 px-3.5 py-2 text-zinc-200 hover:bg-zinc-800"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={closingRam || selectedPids.size === 0}
                  onClick={handleConfirmFreeRam}
                  className="rounded-lg bg-zinc-100 px-4 py-2 font-semibold text-zinc-950 hover:bg-white disabled:opacity-40"
                >
                  {closingRam ? "Encerrando..." : "Fechar selecionados"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
