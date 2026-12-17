import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Zap,
  Sparkles,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Gamepad2,
  RefreshCw,
  X,
} from "lucide-react";
import { api } from "../lib/tauri";
import type { AppearanceProfileId } from "../types/clearframe";
import { CommandPreview } from "../components/CommandPreview";

const PROFILE_PRESETS: Record<
  Exclude<AppearanceProfileId, "custom">,
  {
    title: string;
    subtitle: string;
    badge?: string;
    values: {
      transparency: boolean;
      windowAnimations: boolean;
      shadows: boolean;
      fontSmoothing: boolean;
      thumbnails: boolean;
      peekAndFade: boolean;
    };
  }
> = {
  performance: {
    title: "Melhor desempenho",
    subtitle: "Desliga transparências, animações, sombras, suavização e miniaturas (igual ao ajuste nativo do Windows).",
    values: {
      transparency: false,
      windowAnimations: false,
      shadows: false,
      fontSmoothing: false,
      thumbnails: false,
      peekAndFade: false,
    },
  },
  balanced: {
    title: "Equilibrado",
    subtitle: "Mantém fontes nítidas e miniaturas de fotos, desligando só transparências e animações pesadas.",
    badge: "Padrão recomendado",
    values: {
      transparency: false,
      windowAnimations: false,
      shadows: false,
      fontSmoothing: true,
      thumbnails: true,
      peekAndFade: false,
    },
  },
  quality: {
    title: "Melhor qualidade",
    subtitle: "Todos os efeitos visuais modernos do Windows ativados (transparência, sombras, animações).",
    values: {
      transparency: true,
      windowAnimations: true,
      shadows: true,
      fontSmoothing: true,
      thumbnails: true,
      peekAndFade: true,
    },
  },
};

export function PowerAppearanceScreen() {
  const { t } = useTranslation();
  const powerQ = useQuery({
    queryKey: ["power-gaming-state"],
    queryFn: api.getPowerAndGamingState,
  });

  const visualsQ = useQuery({
    queryKey: ["visual-effects-state"],
    queryFn: api.getVisualEffectsState,
  });

  const [selectedProfile, setSelectedProfile] = useState<AppearanceProfileId>("balanced");
  const [customEffects, setCustomEffects] = useState({
    transparency: false,
    windowAnimations: false,
    shadows: false,
    fontSmoothing: true,
    thumbnails: true,
    peekAndFade: false,
  });

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [lastCmd, setLastCmd] = useState<string | null>(null);
  const [visualsModal, setVisualsModal] = useState<{
    title: string;
    message: string;
    command: string | null;
  } | null>(null);
  const [restartingExplorer, setRestartingExplorer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visualsQ.data) {
      setSelectedProfile(visualsQ.data.profile);
      setCustomEffects({
        transparency: visualsQ.data.transparency,
        windowAnimations: visualsQ.data.windowAnimations,
        shadows: visualsQ.data.shadows,
        fontSmoothing: visualsQ.data.fontSmoothing,
        thumbnails: visualsQ.data.thumbnails,
        peekAndFade: visualsQ.data.peekAndFade,
      });
    }
  }, [visualsQ.data]);

  const handleSelectProfile = (p: AppearanceProfileId) => {
    setSelectedProfile(p);
    if (p !== "custom") {
      setCustomEffects(PROFILE_PRESETS[p].values);
    }
  };

  const handleSetPowerPlan = async (guid: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.setPowerPlan(guid, false);
      setFeedback(res.message);
      setLastCmd(res.command);
      powerQ.refetch();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRestorePower = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.restorePowerDefaults();
      setFeedback(res.message);
      setLastCmd(res.command);
      powerQ.refetch();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyVisuals = async () => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.applyVisualEffects(selectedProfile, customEffects, false);
      setLastCmd(res.command);
      setVisualsModal({
        title: "Appearance applied",
        message: res.message,
        command: res.command,
      });
      visualsQ.refetch();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreVisuals = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.restoreVisualEffectsDefault();
      setVisualsModal({
        title: "Default appearance restored",
        message: res.message,
        command: "SystemParametersInfoW(RestoreVisualEffectsBackup)",
      });
      visualsQ.refetch();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-white/[0.06] pb-4">
        <h1 className="text-xl font-semibold tracking-tight text-zinc-100">{t("power.title")}</h1>
        <p className="mt-1 text-xs text-zinc-400">{t("power.subtitle")}</p>
      </div>

      {feedback && (
        <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback}</span>
          </div>
          {lastCmd && <CommandPreview command={lastCmd} label="Command executed" />}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* SECTION 1: POWER PLANS */}
      <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
              <Zap className="h-4 w-4 text-amber-400" />
              Plano de Energia (<span className="font-mono text-xs">powercfg</span>)
            </h2>
            {powerQ.data && (
              <p className="mt-1 text-xs text-zinc-400">
                <strong className="text-zinc-200">{powerQ.data.cpuName}</strong> —{" "}
                {powerQ.data.cpuRecommendation}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleRestorePower}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restaurar padrão
          </button>
        </div>

        {/* Explicit High Performance honest warning */}
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] p-3.5 text-xs text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <div className="font-semibold text-amber-200">
              Sobre o plano Alto Desempenho / Desempenho Máximo:
            </div>
            <p className="mt-1 leading-relaxed text-amber-100/90">
              {powerQ.data?.highPerformanceWarning ??
                "O clock do processador fica alto o tempo todo. Isso aumenta a temperatura e o consumo de energia (e, em notebooks, reduz a bateria). Use apenas se o seu processador for mais antigo e tiver dificuldade para subir o clock durante os jogos. Em processadores modernos, o plano Equilibrado costuma entregar o mesmo desempenho com menos calor."}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {(powerQ.data?.plans ?? []).map((plan) => (
            <div
              key={plan.guid}
              className={`flex flex-col justify-between rounded-xl border p-4 ${
                plan.active
                  ? "border-emerald-500/45 bg-emerald-500/[0.07]"
                  : "border-zinc-800 bg-zinc-950/60"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-100">{plan.name}</span>
                  {plan.active && (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      Ativo
                    </span>
                  )}
                </div>
                {plan.recommended && (
                  <span className="mt-1.5 inline-block rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                    Padrão recomendado
                  </span>
                )}
                <div className="mt-2 font-mono text-[10px] text-zinc-500">{plan.guid}</div>
              </div>
              <button
                type="button"
                disabled={busy || plan.active}
                onClick={() => handleSetPowerPlan(plan.guid)}
                className="mt-4 w-full rounded-lg border border-zinc-700 bg-zinc-900 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-40"
              >
                {plan.active ? "Em uso" : "Ativar plano"}
              </button>
            </div>
          ))}
        </div>

        {/* Game Mode & HAGS */}
        {powerQ.data && (
          <div className="grid grid-cols-1 gap-3 pt-2 md:grid-cols-2">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Gamepad2 className="h-4 w-4 text-emerald-400" />
                  Modo de Jogo (Game Mode)
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    powerQ.data.gaming.gameModeEnabled
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-zinc-800 text-zinc-400"
                  }`}
                >
                  {powerQ.data.gaming.gameModeEnabled ? "Ativado" : "Desativado"}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                {powerQ.data.gaming.gameModeExplanation}
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Sparkles className="h-4 w-4 text-sky-400" />
                  HAGS (Agendamento de GPU)
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    powerQ.data.gaming.hagsEnabled
                      ? "bg-sky-500/15 text-sky-300"
                      : "bg-zinc-800 text-zinc-400"
                  }`}
                >
                  {!powerQ.data.gaming.hagsSupported
                    ? "Não detectado"
                    : powerQ.data.gaming.hagsEnabled
                      ? "Ativado"
                      : "Desativado"}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                {powerQ.data.gaming.hagsExplanation}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* SECTION 2: WINDOWS APPEARANCE & PERFORMANCE */}
      <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Aparência e Desempenho do Windows
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Escolha o equilíbrio visual. O Clearframe faz backup automático das suas chaves de
              efeitos visuais antes de aplicar.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleRestoreVisuals}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restaurar aparência padrão
          </button>
        </div>

        {/* 4 Profile Cards */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          {(["performance", "balanced", "quality"] as const).map((pid) => {
            const p = PROFILE_PRESETS[pid];
            const active = selectedProfile === pid;
            return (
              <button
                key={pid}
                type="button"
                onClick={() => handleSelectProfile(pid)}
                className={`rounded-xl border p-3.5 text-left transition ${
                  active
                    ? "border-emerald-500/50 bg-emerald-500/10"
                    : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-zinc-100">{p.title}</span>
                  {p.badge && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-medium text-emerald-300">
                      Recomendado
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{p.subtitle}</p>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => handleSelectProfile("custom")}
            className={`rounded-xl border p-3.5 text-left transition ${
              selectedProfile === "custom"
                ? "border-emerald-500/50 bg-emerald-500/10"
                : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-700"
            }`}
          >
            <span className="text-xs font-semibold text-zinc-100">Personalizado</span>
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
              Escolha manualmente cada efeito visual abaixo.
            </p>
          </button>
        </div>

        {/* Live Visual Preview + Individual Switches */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Interactive Preview Mockup */}
          <div className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-gradient-to-br from-sky-950/40 via-zinc-950 to-emerald-950/30 p-4 lg:col-span-5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Pré-visualização do perfil selecionado
            </div>
            <div
              className={`my-4 rounded-xl border border-zinc-700/80 p-4 transition-all ${
                customEffects.transparency
                  ? "bg-zinc-900/60 backdrop-blur-md"
                  : "bg-zinc-900"
              } ${customEffects.shadows ? "shadow-2xl shadow-black/80" : "shadow-none"}`}
            >
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-600" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-600" />
                <span className="ml-2 text-xs font-medium text-zinc-200">
                  Janela do Windows
                </span>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 text-[10px] text-zinc-300">
                  {customEffects.thumbnails ? "IMG" : "ICO"}
                </div>
                <div className="text-xs">
                  <div className={customEffects.fontSmoothing ? "antialiased text-zinc-100" : "text-zinc-300"}>
                    {customEffects.fontSmoothing
                      ? "Fontes suavizadas (ClearType)"
                      : "Fontes sem suavização"}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    {customEffects.windowAnimations
                      ? "Animações ao abrir/minimizar ligadas"
                      : "Abertura instantânea sem animações"}
                  </div>
                </div>
              </div>
            </div>
            <div className="text-[11px] text-zinc-400">
              Transparência: <strong>{customEffects.transparency ? "Sim" : "Não"}</strong> ·
              Sombras: <strong>{customEffects.shadows ? "Sim" : "Não"}</strong> · Miniaturas:{" "}
              <strong>{customEffects.thumbnails ? "Sim" : "Não"}</strong>
            </div>
          </div>

          {/* Individual Toggles */}
          <div className="space-y-2 lg:col-span-7">
            {(
              [
                [
                  "transparency",
                  "Transparência (Acrylic / Mica)",
                  "Desligar reduz trabalho de composição na GPU integrada.",
                ],
                [
                  "windowAnimations",
                  "Animações ao minimizar e maximizar janelas",
                  "Desligar deixa o sistema mais ágil em hardware mais modesto.",
                ],
                [
                  "shadows",
                  "Sombras sob janelas",
                  "Efeito cosmético leve; desligar simplifica o desenho das bordas.",
                ],
                [
                  "fontSmoothing",
                  "Suavização das bordas de fontes (ClearType)",
                  "Recomendado manter ligado para não prejudicar a leitura.",
                ],
                [
                  "thumbnails",
                  "Mostrar miniaturas em vez de ícones",
                  "Útil para ver fotos no Explorer; desligar economiza disco em HDD.",
                ],
                [
                  "peekAndFade",
                  "Efeitos de esmaecimento (Fade) em menus",
                  "Menus abrem instantaneamente quando desligado.",
                ],
              ] as const
            ).map(([key, title, desc]) => (
              <label
                key={key}
                className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="font-medium text-zinc-100">{title}</div>
                  <div className="text-[11px] text-zinc-500">{desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={customEffects[key]}
                  onChange={(e) => {
                    setSelectedProfile("custom");
                    setCustomEffects((prev) => ({ ...prev, [key]: e.target.checked }));
                  }}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
            ))}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleApplyVisuals}
                className="rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {busy ? t("power.applying") : t("power.applyProfile")}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Post-Apply Confirmation Modal */}
      {visualsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-zinc-800 bg-[#111115] shadow-2xl">
            <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-4">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                <h3 className="text-sm font-semibold text-zinc-100">{visualsModal.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setVisualsModal(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 px-5 py-4 text-xs text-zinc-300">
              <p className="leading-relaxed">{visualsModal.message}</p>
              <p className="text-zinc-400">
                Transparency, animations, shadows, and font smoothing take effect immediately via
                Windows API. Restarting Explorer is optional (only needed to refresh folder
                thumbnails or taskbar caches on already-open windows).
              </p>
              {visualsModal.command && (
                <CommandPreview command={visualsModal.command} label="Win32 API / Registry applied" />
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950/60 px-5 py-3.5 text-xs">
              <button
                type="button"
                disabled={restartingExplorer}
                onClick={async () => {
                  setRestartingExplorer(true);
                  try {
                    await api.restartExplorer();
                    setVisualsModal(null);
                    setFeedback("Windows Explorer restarted and visual effects refreshed.");
                  } finally {
                    setRestartingExplorer(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3.5 py-2 font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${restartingExplorer ? "animate-spin" : ""}`} />
                {restartingExplorer ? "Restarting..." : "Restart Windows Explorer"}
              </button>
              <button
                type="button"
                onClick={() => setVisualsModal(null)}
                className="rounded-lg bg-zinc-100 px-4 py-2 font-semibold text-zinc-950 hover:bg-white"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
