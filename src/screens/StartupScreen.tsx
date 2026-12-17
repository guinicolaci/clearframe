import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Rocket,
  Cpu,
  Package,
  Gamepad2,
  ShieldAlert,
  RefreshCw,
  CheckCircle2,
  X,
} from "lucide-react";
import { api } from "../lib/tauri";
import { formatBytes } from "../lib/format";
import type { BeforeGamePlan } from "../types/clearframe";
import { RiskBadge } from "../components/RiskBadge";

type SubTab = "startup" | "processes" | "programs";

export function StartupScreen() {
  const [tab, setTab] = useState<SubTab>("startup");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [excludedNames, setExcludedNames] = useState<string[]>(["Discord.exe", "Spotify.exe"]);
  const [gamePlan, setGamePlan] = useState<BeforeGamePlan | null>(null);
  const [selectedPids, setSelectedPids] = useState<Set<number>>(new Set());
  const [executingGameMode, setExecutingGameMode] = useState(false);

  const startupQ = useQuery({
    queryKey: ["startup-items"],
    queryFn: api.listStartupItems,
  });

  const procQ = useQuery({
    queryKey: ["running-processes"],
    queryFn: api.listRunningProcesses,
    enabled: tab === "processes",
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

  const handleOpenBeforeGame = async () => {
    setError(null);
    try {
      const plan = await api.createBeforeGamePlan(excludedNames);
      setGamePlan(plan);
      setSelectedPids(new Set(plan.processes.map((p) => p.pid)));
    } catch (e) {
      setError(String(e));
    }
  };

  const handleExecuteBeforeGame = async () => {
    if (!gamePlan) return;
    setExecutingGameMode(true);
    try {
      const res = await api.executeBeforeGamePlan(gamePlan.planId, Array.from(selectedPids));
      setFeedback(
        `Perfil "Antes de Jogar": ${res.closedCount} processo(s) encerrado(s), ~${formatBytes(
          res.freedBytes
        )} de RAM liberados.`
      );
      setGamePlan(null);
      procQ.refetch();
    } catch (e) {
      setError(String(e));
    } finally {
      setExecutingGameMode(false);
    }
  };

  const toggleException = (name: string) => {
    setExcludedNames((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Inicialização, Processos e Programas
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Controle o que inicia com o Windows e libere RAM real antes de jogar. Anti-cheats
            (Vanguard, EAC, BattlEye) são protegidos automaticamente.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenBeforeGame}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
        >
          <Gamepad2 className="h-4 w-4" />
          Perfil &ldquo;Antes de Jogar&rdquo; (Dry-Run)
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          {[
            { id: "startup" as const, label: "Inicialização (Startup)", Icon: Rocket },
            { id: "processes" as const, label: "Processos (RAM / CPU)", Icon: Cpu },
            { id: "programs" as const, label: "Programas Pesados", Icon: Package },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                tab === id
                  ? "bg-zinc-800 text-zinc-100"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            if (tab === "startup") startupQ.refetch();
            if (tab === "processes") procQ.refetch();
            if (tab === "programs") progQ.refetch();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar
        </button>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* STARTUP TAB */}
      {tab === "startup" && (
        <div className="space-y-2.5">
          {(startupQ.data ?? []).map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-[#111114] p-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-zinc-100">{item.name}</span>
                  <RiskBadge risk={item.risk} compact />
                  <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                    {item.category}
                  </span>
                  <span className="rounded bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400">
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

              <div className="flex items-center gap-2">
                {item.isAntiCheat || item.risk === "critical" ? (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Protegido
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleToggleStartup(item.id, !item.enabled)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                      item.enabled
                        ? "border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                        : "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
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

      {/* PROCESSES TAB */}
      {tab === "processes" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800 bg-[#111114] p-3 text-xs">
            <span className="text-zinc-400">Exceções no &ldquo;Antes de Jogar&rdquo;:</span>
            {["Discord.exe", "Spotify.exe", "obs64.exe", "steam.exe"].map((name) => {
              const kept = excludedNames.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggleException(name)}
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition ${
                    kept
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : "border-zinc-700 bg-zinc-900 text-zinc-400"
                  }`}
                >
                  {kept ? "Manter: " : "Permitir fechar: "}
                  {name}
                </button>
              );
            })}
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-800 bg-[#111114]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-950/60 text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Processo</th>
                  <th className="px-4 py-2.5 font-medium">Categoria</th>
                  <th className="px-4 py-2.5 font-medium">Risco</th>
                  <th className="px-4 py-2.5 text-right font-medium">RAM</th>
                  <th className="px-4 py-2.5 text-right font-medium">CPU</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {(procQ.data ?? []).map((p) => (
                  <tr key={p.pid} className="hover:bg-zinc-900/50">
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-medium text-zinc-100">{p.name}</div>
                      <div className="text-[11px] text-zinc-500">{p.explanation}</div>
                    </td>
                    <td className="px-4 py-2.5 text-zinc-300">{p.category}</td>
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
        </div>
      )}

      {/* INSTALLED PROGRAMS TAB */}
      {tab === "programs" && (
        <div className="space-y-2.5">
          {(progQ.data ?? []).map((prog) => (
            <div
              key={prog.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-[#111114] p-4"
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
              <div className="text-right font-mono text-xs text-zinc-200 tabular-nums">
                {prog.estimatedSizeBytes > 0 ? formatBytes(prog.estimatedSizeBytes) : "—"}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Before Game Dry-Run Modal */}
      {gamePlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114]">
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Perfil &ldquo;Antes de Jogar&rdquo; — Revisão Dry-Run
                </h3>
                <p className="text-xs text-zinc-400">
                  Marque apenas os aplicativos em segundo plano que deseja encerrar agora. Anti-cheats
                  e processos do sistema nunca aparecem aqui.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGamePlan(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto px-5 py-4">
              {gamePlan.processes.length === 0 ? (
                <p className="text-xs text-zinc-400">
                  Nenhum aplicativo pesado não essencial elegível foi encontrado em execução.
                </p>
              ) : (
                gamePlan.processes.map((p) => (
                  <label
                    key={p.pid}
                    className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedPids.has(p.pid)}
                        onChange={() =>
                          setSelectedPids((prev) => {
                            const next = new Set(prev);
                            if (next.has(p.pid)) next.delete(p.pid);
                            else next.add(p.pid);
                            return next;
                          })
                        }
                        className="accent-emerald-500"
                      />
                      <div>
                        <div className="font-mono font-medium text-zinc-100">{p.name}</div>
                        <div className="text-[11px] text-zinc-500">{p.explanation}</div>
                      </div>
                    </div>
                    <span className="font-mono text-emerald-300 tabular-nums">
                      {formatBytes(p.memoryBytes)}
                    </span>
                  </label>
                ))
              )}
            </div>
            <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/60 px-5 py-3.5 text-xs">
              <span className="text-zinc-400">
                Selecionados: {selectedPids.size} processo(s)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setGamePlan(null)}
                  className="rounded-lg border border-zinc-700 px-3.5 py-2 text-zinc-200 hover:bg-zinc-800"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={executingGameMode || selectedPids.size === 0}
                  onClick={handleExecuteBeforeGame}
                  className="rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  {executingGameMode ? "Fechando..." : "Confirmar e liberar RAM"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
