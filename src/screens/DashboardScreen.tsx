import { useQuery } from "@tanstack/react-query";
import {
  Cpu,
  HardDrive,
  MemoryStick,
  ShieldCheck,
  Sparkles,
  PieChart,
  Gamepad2,
  Laptop,
  AlertTriangle,
  RefreshCw,
  Shield,
} from "lucide-react";
import { api } from "../lib/tauri";
import { formatBytes, formatPercent } from "../lib/format";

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
  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: ["system-overview"],
    queryFn: api.getSystemOverview,
    staleTime: 15_000,
  });

  const handleRequestAdmin = async () => {
    try {
      await api.relaunchAsAdmin(
        "Permite limpar C:\\Windows\\Temp, executar TRIM/sfc/DISM e criar pontos de restauração."
      );
    } catch {
      // User cancelled UAC prompt
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Visão Geral do Sistema
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Diagnóstico real e 100% offline. Nenhuma alteração acontece sem Dry-Run e sua confirmação.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {data && !data.isAdmin && (
            <button
              type="button"
              onClick={handleRequestAdmin}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20"
            >
              <Shield className="h-3.5 w-3.5" />
              Reiniciar como Admin
            </button>
          )}
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Atualizar
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
          Erro ao coletar métricas: {String(error)}
        </div>
      )}

      {/* Hero Scan Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/[0.08] via-[#111114] to-[#111114] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Dry-Run obrigatório · Denylist protege Windows, Saves e Anti-Cheats
            </div>
            <h2 className="text-xl font-semibold text-zinc-100">
              {isLoading
                ? "Estimando caches temporários seguros..."
                : `Estimativa rápida recuperável: ${formatBytes(
                    data?.reclaimableEstimateBytes ?? 0
                  )}`}
            </h2>
            <p className="max-w-2xl text-xs leading-relaxed text-zinc-400">
              Inclui pastas temporárias, Shader Caches (DirectX/NVIDIA/AMD) e CrashDumps. Clique em
              Escanear para gerar um plano completo Dry-Run e revisar item por item.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("cleanup")}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-zinc-950 shadow-lg shadow-emerald-500/15 transition hover:bg-emerald-400"
          >
            <Sparkles className="h-4 w-4" />
            Escanear (Dry-Run)
          </button>
        </div>
      </div>

      {/* Hardware KPI Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Cpu className="h-4 w-4 text-sky-400" />
              Processador
            </span>
            <span className="font-mono text-zinc-300 tabular-nums">
              {data ? `${data.cpuUsagePercent.toFixed(0)}% uso` : "—"}
            </span>
          </div>
          <div className="mt-2 truncate text-sm font-semibold text-zinc-100" title={data?.cpuName}>
            {data?.cpuName ?? "Carregando..."}
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
            {data ? `${data.cpuCores} threads · ${data.cpuGenerationHint}` : ""}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <MemoryStick className="h-4 w-4 text-violet-400" />
              Memória RAM
            </span>
            <span className="font-mono text-zinc-300 tabular-nums">
              {data ? formatPercent(data.ramUsagePercent, 0) : "—"}
            </span>
          </div>
          <div className="mt-2 font-mono text-base font-semibold text-zinc-100 tabular-nums">
            {data
              ? `${formatBytes(data.ramUsedBytes)} / ${formatBytes(data.ramTotalBytes)}`
              : "Carregando..."}
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-violet-500 transition-all"
              style={{ width: `${Math.min(100, data?.ramUsagePercent ?? 0)}%` }}
            />
          </div>
          {data && data.ramTotalBytes <= 8.5 * 1024 * 1024 * 1024 && (
            <p className="mt-2 flex items-center gap-1 text-[11px] text-amber-300">
              <AlertTriangle className="h-3 w-3 shrink-0" />
              RAM ≤ 8 GB: revise o Startup e o perfil Antes de Jogar.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <HardDrive className="h-4 w-4 text-emerald-400" />
              Sistema
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                data?.isAdmin
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-zinc-800 text-zinc-300"
              }`}
            >
              {data?.isAdmin ? "Administrador" : "Usuário padrão"}
            </span>
          </div>
          <div className="mt-2 truncate text-sm font-semibold text-zinc-100">
            {data?.hostname ?? "—"}
          </div>
          <p className="mt-1.5 text-xs text-zinc-400">{data?.osVersion ?? "Windows 10/11"}</p>
        </div>
      </div>

      {/* Disks Section */}
      <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Unidades de Disco</h3>
            <p className="text-xs text-zinc-400">
              Mantenha pelo menos 15% livres em SSDs e HDDs para evitar queda de desempenho.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("disk")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
          >
            <PieChart className="h-3.5 w-3.5 text-sky-400" />
            Abrir Analisador (WinDirStat)
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {(data?.disks ?? []).map((disk) => {
            const usedPct = 100 - disk.freePercent;
            const lowSpace = disk.freePercent < 15;
            return (
              <div
                key={disk.mountPoint}
                className={`rounded-xl border p-4 ${
                  lowSpace
                    ? "border-amber-500/35 bg-amber-500/[0.04]"
                    : "border-zinc-800 bg-zinc-950/50"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-zinc-100">
                      {disk.mountPoint}
                    </span>
                    {disk.name && (
                      <span className="text-xs text-zinc-400">{disk.name}</span>
                    )}
                    {disk.isSsd !== null && (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-300">
                        {disk.isSsd ? "SSD" : "HDD"}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-xs text-zinc-300 tabular-nums">
                    {formatBytes(disk.availableBytes)} livres ({disk.freePercent.toFixed(1)}%)
                  </span>
                </div>
                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className={`h-full rounded-full ${
                      lowSpace ? "bg-amber-400" : "bg-emerald-500"
                    }`}
                    style={{ width: `${Math.min(100, usedPct)}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
                  <span>
                    Usado: {formatBytes(disk.usedBytes)} / {formatBytes(disk.totalBytes)} (
                    {disk.fileSystem})
                  </span>
                  {lowSpace && (
                    <span className="font-medium text-amber-300">
                      Abaixo de 15% livres
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Actions Grid */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate("disk")}
          className="group rounded-2xl border border-zinc-800/80 bg-[#111114] p-4 text-left transition hover:border-zinc-700 hover:bg-zinc-900/70"
        >
          <PieChart className="h-5 w-5 text-sky-400" />
          <div className="mt-3 text-sm font-semibold text-zinc-100">
            Analisador estilo WinDirStat
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Mapa de blocos proporcional ao tamanho + pastas mais pesadas + &ldquo;Posso apagar
            isso?&rdquo;.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("startup")}
          className="group rounded-2xl border border-zinc-800/80 bg-[#111114] p-4 text-left transition hover:border-zinc-700 hover:bg-zinc-900/70"
        >
          <Gamepad2 className="h-5 w-5 text-emerald-400" />
          <div className="mt-3 text-sm font-semibold text-zinc-100">
            Perfil &ldquo;Antes de Jogar&rdquo;
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Revise apps em segundo plano e libere RAM real sem nunca tocar em anti-cheats.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("laptop")}
          className="group rounded-2xl border border-zinc-800/80 bg-[#111114] p-4 text-left transition hover:border-zinc-700 hover:bg-zinc-900/70"
        >
          <Laptop className="h-5 w-5 text-amber-400" />
          <div className="mt-3 text-sm font-semibold text-zinc-100">
            Diagnóstico Notebook Antigo
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Detecta gargalos reais (HDD/SSD, RAM, calor, bateria, antivírus duplicado) sem placebo.
          </p>
        </button>
      </div>
    </div>
  );
}
