import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Rocket, Cpu, Package, ShieldAlert, RefreshCw, CheckCircle2 } from "lucide-react";
import { api } from "../lib/tauri";
import { formatBytes } from "../lib/format";
import { RiskBadge } from "../components/RiskBadge";

type SubTab = "startup" | "processes" | "programs";

export function StartupScreen() {
  const [tab, setTab] = useState<SubTab>("startup");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const startupQ = useQuery({
    queryKey: ["startup-items"],
    queryFn: api.listStartupItems,
  });

  const procQ = useQuery({
    queryKey: ["running-processes"],
    queryFn: api.listRunningProcesses,
    enabled: tab === "processes",
    refetchInterval: tab === "processes" ? 3000 : false,
  });

  const progQ = useQuery({
    queryKey: ["installed-programs"],
    queryFn: api.listInstalledPrograms,
    enabled: tab === "programs",
  });

  const handleToggleStartup = async (id: string, enable: boolean) => {
    setError(null);
    setFeedback(null);
    try {
      const res = await api.toggleStartupItem(id, enable);
      setFeedback(res.message);
      startupQ.refetch();
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
            Inicialização e Processos
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Gerencie programas que iniciam com o Windows, processos em execução e softwares
            instalados. Anti-cheats permanecem protegidos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (tab === "startup") startupQ.refetch();
            if (tab === "processes") procQ.refetch();
            if (tab === "programs") progQ.refetch();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111115] px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar
        </button>
      </div>

      <div className="flex items-center gap-1 rounded-lg border border-white/[0.06] bg-[#111115] p-1 w-fit">
        {[
          { id: "startup" as const, label: "Inicialização", Icon: Rocket },
          { id: "processes" as const, label: "Processos (RAM / CPU)", Icon: Cpu },
          { id: "programs" as const, label: "Programas Instalados", Icon: Package },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              tab === id ? "bg-white/[0.1] text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.07] px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {tab === "startup" && (
        <div className="space-y-2">
          {(startupQ.data ?? []).map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#111115] p-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-zinc-100">{item.name}</span>
                  <RiskBadge risk={item.risk} compact />
                  <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-[10px] text-zinc-300">
                    {item.category}
                  </span>
                  <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-500">
                    Impacto:{" "}
                    {item.impact === "high"
                      ? "Alto"
                      : item.impact === "medium"
                        ? "Médio"
                        : "Baixo"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-400">{item.explanation}</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">{item.consequence}</p>
              </div>

              <div>
                {item.isAntiCheat || item.risk === "critical" ? (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/25 bg-rose-500/[0.08] px-3 py-1.5 text-xs text-rose-300">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Protegido
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleToggleStartup(item.id, !item.enabled)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      item.enabled
                        ? "border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                        : "border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                    }`}
                  >
                    {item.enabled ? "Desativar no Boot" : "Reativar no Boot"}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "processes" && (
        <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#111115]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.06] bg-zinc-950/60 text-zinc-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Processo</th>
                <th className="px-4 py-2.5 font-medium">Categoria</th>
                <th className="px-4 py-2.5 font-medium">Risco</th>
                <th className="px-4 py-2.5 text-right font-medium">RAM</th>
                <th className="px-4 py-2.5 text-right font-medium">CPU</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {(procQ.data ?? []).map((p) => (
                <tr key={p.pid} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-2.5">
                    <div className="font-mono font-medium text-zinc-100">{p.name}</div>
                    <div className="text-[11px] text-zinc-500">{p.explanation}</div>
                  </td>
                  <td className="px-4 py-2.5 text-zinc-400">{p.category}</td>
                  <td className="px-4 py-2.5">
                    <RiskBadge risk={p.risk} compact />
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-zinc-200 tabular-nums">
                    {formatBytes(p.memoryBytes)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-zinc-400 tabular-nums">
                    {p.cpuPercent.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "programs" && (
        <div className="space-y-2">
          {(progQ.data ?? []).map((prog) => (
            <div
              key={prog.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#111115] p-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-zinc-100">{prog.name}</span>
                  <RiskBadge risk={prog.risk} compact />
                  {prog.version && (
                    <span className="font-mono text-[11px] text-zinc-500">v{prog.version}</span>
                  )}
                </div>
                <p className="mt-1 text-xs text-zinc-400">
                  {prog.publisher ? `${prog.publisher} · ` : ""}
                  {prog.explanation}
                </p>
              </div>
              <div className="text-right font-mono text-xs text-zinc-300 tabular-nums">
                {prog.estimatedSizeBytes > 0 ? formatBytes(prog.estimatedSizeBytes) : "—"}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
