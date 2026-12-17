import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Laptop,
  Thermometer,
  Battery,
  HardDrive,
  ShieldAlert,
  Wrench,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Info,
  Terminal,
} from "lucide-react";
import { api } from "../lib/tauri";
import type { ScreenId } from "./DashboardScreen";

interface LaptopScreenProps {
  onNavigate: (screen: ScreenId) => void;
}

export function LaptopScreen({ onNavigate }: LaptopScreenProps) {
  const diagQ = useQuery({
    queryKey: ["laptop-diagnostics"],
    queryFn: api.getLaptopDiagnostics,
  });

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repairLines, setRepairLines] = useState<string[]>([]);
  const [repairRunning, setRepairRunning] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    api.onRepairCommandOutput((ev) => {
      setRepairLines((prev) => [...prev.slice(-150), ev.line]);
      if (ev.done) {
        setRepairRunning(false);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const d = diagQ.data;

  const runAction = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const msg = await fn();
      setFeedback(msg);
      diagQ.refetch();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleStartRepair = async (kind: "sfc" | "dism") => {
    setError(null);
    setRepairLines([
      kind === "sfc"
        ? "> Executando: sfc /scannow (pode levar vários minutos)..."
        : "> Executando: DISM /Online /Cleanup-Image /RestoreHealth (pode levar vários minutos)...",
    ]);
    setRepairRunning(true);
    try {
      await api.runSystemRepairCommand(kind);
    } catch (e) {
      setRepairRunning(false);
      setError(String(e));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-zinc-100">
            <Laptop className="h-6 w-6 text-amber-400" />
            Módulo Notebook Antigo &amp; Diagnóstico de Gargalo
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Medimos o gargalo real do seu hardware antes de sugerir qualquer ajuste. Zero placebo:
            sem limpador de registro, sem limpador de RAM e sem desativar o Windows Defender.
          </p>
        </div>

        <button
          type="button"
          onClick={() => diagQ.refetch()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${diagQ.isFetching ? "animate-spin" : ""}`} />
          Reanalisar hardware
        </button>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span className="whitespace-pre-wrap">{feedback}</span>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Telemetry Summary Strip */}
      {d && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4">
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <HardDrive className="h-3.5 w-3.5 text-sky-400" />
              Disco principal (C:)
            </div>
            <div className="mt-1.5 text-sm font-semibold text-zinc-100">
              {d.primaryDiskIsSsd === true
                ? "SSD (TRIM apenas)"
                : d.primaryDiskIsSsd === false
                  ? "HDD Mecânico"
                  : "Tipo não reportado"}
            </div>
            <div className="mt-1 text-[11px] text-zinc-400">
              {d.primaryDiskFreePercent.toFixed(1)}% livres
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4">
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <Thermometer className="h-3.5 w-3.5 text-amber-400" />
              Temperatura CPU
            </div>
            <div className="mt-1.5 font-mono text-sm font-semibold text-zinc-100">
              {d.cpuTempCelsius !== null ? `${d.cpuTempCelsius.toFixed(1)} °C` : "Não exposto via ACPI"}
            </div>
            <div className="mt-1 text-[11px] text-zinc-400">
              Limite atual AC: {d.maxProcessorStateAc !== null ? `${d.maxProcessorStateAc}%` : "100%"}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4">
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <Battery className="h-3.5 w-3.5 text-emerald-400" />
              Saúde da bateria
            </div>
            <div className="mt-1.5 font-mono text-sm font-semibold text-zinc-100">
              {!d.battery.present
                ? "Desktop / Sem bateria"
                : d.battery.healthPercent !== null
                  ? `${d.battery.healthPercent.toFixed(0)}% saúde`
                  : `${d.battery.chargePercent ?? "—"}% carga`}
            </div>
            <div className="mt-1 text-[11px] text-zinc-400">
              {d.battery.cycleCount ? `${d.battery.cycleCount} ciclos` : "Gere batteryreport abaixo"}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4">
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <ShieldAlert className="h-3.5 w-3.5 text-violet-400" />
              Antivírus detectados
            </div>
            <div className="mt-1.5 truncate text-sm font-semibold text-zinc-100">
              {d.antivirusNames.length > 0 ? d.antivirusNames.join(", ") : "Windows Defender"}
            </div>
            <div className="mt-1 text-[11px] text-zinc-400">
              {d.duplicateAntivirusWarning
                ? "Conflito: mais de 1 antivírus!"
                : "Sem conflito de antivírus"}
            </div>
          </div>
        </div>
      )}

      {/* Bottleneck Findings */}
      {d && d.findings.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-zinc-200">
            Gargalos e recomendações honestas para esta máquina
          </h2>
          {d.findings.map((f) => (
            <div
              key={f.id}
              className={`rounded-xl border p-4 text-xs ${
                f.severity === "high"
                  ? "border-amber-500/35 bg-amber-500/[0.06]"
                  : "border-zinc-800 bg-[#111114]"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-zinc-100">
                    {f.severity === "high" ? (
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                    ) : (
                      <Info className="h-4 w-4 text-sky-400" />
                    )}
                    {f.title}
                  </div>
                  <p className="text-zinc-300">{f.detail}</p>
                  <p className="text-zinc-400">
                    <strong className="text-zinc-200">Impacto honesto:</strong> {f.honestImpact}
                  </p>
                </div>
                {f.actionId === "go_startup" && (
                  <button
                    type="button"
                    onClick={() => onNavigate("startup")}
                    className="shrink-0 rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
                  >
                    Abrir Startup
                  </button>
                )}
                {f.actionId === "go_cleanup" && (
                  <button
                    type="button"
                    onClick={() => onNavigate("cleanup")}
                    className="shrink-0 rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
                  >
                    Abrir Limpeza
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Action Cards Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Disk SSD vs HDD card */}
        <div className="space-y-3 rounded-2xl border border-zinc-800 bg-[#111114] p-5 text-xs">
          <h3 className="text-sm font-semibold text-zinc-100">
            Disco (HDD vs SSD) &amp; Serviços
          </h3>
          {d?.primaryDiskIsSsd === true ? (
            <div className="space-y-3">
              <p className="text-zinc-400">
                SSD detectado em C:. A desfragmentação está{" "}
                <strong className="text-rose-300">bloqueada por segurança</strong>. Você pode rodar
                apenas o comando oficial TRIM (<span className="font-mono">defrag C: /L</span>).
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const r = await api.runSsdTrim("C");
                    return `${r.command}\n${r.output}`;
                  })
                }
                className="rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                Executar TRIM no SSD (C:)
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-zinc-400">
                Em HDDs, desligar <strong>Windows Search</strong> e <strong>SysMain</strong> ajuda a
                evitar &ldquo;Disco em 100%&rdquo;. (Lembrete honesto: trocar o HDD por um SSD ainda
                é o maior ganho de desempenho possível.)
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const r = await api.toggleHddService(
                        "WSearch",
                        !(d?.windowsSearchRunning ?? true),
                        true
                      );
                      return r.output;
                    })
                  }
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
                >
                  {d?.windowsSearchRunning ? "Desativar" : "Reativar"} Windows Search
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const r = await api.toggleHddService(
                        "SysMain",
                        !(d?.sysMainRunning ?? true),
                        true
                      );
                      return r.output;
                    })
                  }
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
                >
                  {d?.sysMainRunning ? "Desativar" : "Reativar"} SysMain
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => (await api.restoreLaptopServices()).output)
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-emerald-300 hover:bg-emerald-500/20"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restaurar serviços
                </button>
              </div>
            </div>
          )}

          {d && (
            <div className="border-t border-zinc-800 pt-3 text-[11px] text-zinc-400">
              <strong className="text-zinc-200">Memória virtual (Pagefile):</strong>{" "}
              {d.pagefileSummary}
            </div>
          )}
        </div>

        {/* Old Laptop Profile & Battery Report */}
        <div className="space-y-3 rounded-2xl border border-zinc-800 bg-[#111114] p-5 text-xs">
          <h3 className="text-sm font-semibold text-zinc-100">
            Perfil &ldquo;Notebook Velho&rdquo; &amp; Bateria
          </h3>
          <p className="text-zinc-400">
            Limitar o estado máximo da CPU para <strong>99%</strong> desativa o turbo boost
            agressivo, reduzindo bastante o calor e o ruído da ventoinha. Se o notebook ainda
            esquentar muito, uma <strong>limpeza física + troca de pasta térmica</strong> resolve
            mais do que qualquer ajuste de software.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(async () => (await api.setMaxProcessorState(99)).message)
              }
              className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 font-medium text-amber-200 hover:bg-amber-500/25"
            >
              Limitar CPU em 99% (menos calor)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(async () => (await api.setMaxProcessorState(100)).message)
              }
              className="rounded-lg border border-zinc-700 px-3.5 py-2 text-zinc-200 hover:bg-zinc-800"
            >
              Restaurar CPU 100%
            </button>
            <button
              type="button"
              onClick={() => onNavigate("power")}
              className="rounded-lg border border-zinc-700 px-3.5 py-2 text-zinc-200 hover:bg-zinc-800"
            >
              Efeitos visuais leves
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-3">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  const r = await api.generateBatteryReport();
                  await api.openInExplorer(r.path);
                  return `Relatório gerado em: ${r.path}`;
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
            >
              <Battery className="h-3.5 w-3.5 text-emerald-400" />
              Gerar batteryreport (powercfg)
            </button>
          </div>
        </div>
      </div>

      {/* System Integrity (sfc & DISM live output) + Driver Vendor Links */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-3 rounded-2xl border border-zinc-800 bg-[#111114] p-5 text-xs lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
                <Wrench className="h-4 w-4 text-sky-400" />
                Verificação oficial de integridade do Windows
              </h3>
              <p className="text-zinc-400">
                Roda apenas ferramentas nativas da Microsoft com saída em tempo real (requer Admin).
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={repairRunning}
                onClick={() => handleStartRepair("sfc")}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
              >
                sfc /scannow
              </button>
              <button
                type="button"
                disabled={repairRunning}
                onClick={() => handleStartRepair("dism")}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
              >
                DISM /RestoreHealth
              </button>
            </div>
          </div>

          <div className="h-44 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] text-zinc-300">
            {repairLines.length === 0 ? (
              <div className="flex items-center gap-2 text-zinc-500">
                <Terminal className="h-3.5 w-3.5" />
                A saída em tempo real de sfc /scannow ou DISM aparecerá aqui.
              </div>
            ) : (
              repairLines.map((line, i) => <div key={i}>{line}</div>)
            )}
          </div>
        </div>

        <div className="space-y-3 rounded-2xl border border-zinc-800 bg-[#111114] p-5 text-xs lg:col-span-4">
          <h3 className="text-sm font-semibold text-zinc-100">
            Drivers oficiais (sem instalador automático)
          </h3>
          <p className="text-zinc-400">
            Nunca baixamos ou instalamos drivers automaticamente. Use apenas as páginas oficiais dos
            fabricantes:
          </p>
          <div className="space-y-2">
            {(d?.driverVendorLinks ?? []).map((link) => (
              <button
                key={link.vendor}
                type="button"
                onClick={() => api.openAllowedUrl(link.url)}
                className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-left text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-900"
              >
                <span>{link.label}</span>
                <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
