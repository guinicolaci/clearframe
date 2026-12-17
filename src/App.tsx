import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LayoutDashboard,
  Eraser,
  HardDrive,
  Activity,
  Boxes,
  SlidersHorizontal,
  Stethoscope,
  ScrollText,
  Languages,
} from "lucide-react";

import { ClearframeLogo } from "./components/ClearframeLogo";
import { ActivityProvider, useActivity } from "./context/ActivityContext";
import { api } from "./lib/tauri";
import { DashboardScreen, type ScreenId } from "./screens/DashboardScreen";
import { CleanupScreen } from "./screens/CleanupScreen";
import { DiskAnalyzerScreen } from "./screens/DiskAnalyzerScreen";
import { StartupScreen } from "./screens/StartupScreen";
import { DebloatScreen } from "./screens/DebloatScreen";
import { PowerAppearanceScreen } from "./screens/PowerAppearanceScreen";
import { LaptopScreen } from "./screens/LaptopScreen";
import { HistoryScreen } from "./screens/HistoryScreen";

const NAV_ITEMS: { id: ScreenId; labelKey: string; Icon: typeof LayoutDashboard }[] = [
  { id: "dashboard", labelKey: "nav.dashboard", Icon: LayoutDashboard },
  { id: "cleanup", labelKey: "nav.cleanup", Icon: Eraser },
  { id: "disk", labelKey: "nav.disk", Icon: HardDrive },
  { id: "startup", labelKey: "nav.startup", Icon: Activity },
  { id: "debloat", labelKey: "nav.debloat", Icon: Boxes },
  { id: "power", labelKey: "nav.power", Icon: SlidersHorizontal },
  { id: "laptop", labelKey: "nav.laptop", Icon: Stethoscope },
  { id: "history", labelKey: "nav.history", Icon: ScrollText },
];

function AppShell() {
  const { t, i18n } = useTranslation();
  const [screen, setScreen] = useState<ScreenId>("dashboard");
  const { runningScreens } = useActivity();

  const toggleLang = () => {
    const next = i18n.language === "pt-BR" ? "en" : "pt-BR";
    i18n.changeLanguage(next);
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0a0a0c] text-zinc-100">
      {/* Sidebar */}
      <aside className="flex w-60 shrink-0 flex-col justify-between border-r border-white/[0.06] bg-[#0d0d10] p-3.5">
        <div className="space-y-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5 px-2 pt-1">
            <ClearframeLogo size={30} />
            <div className="text-sm font-semibold tracking-tight text-zinc-100">
              {t("app.name")}
            </div>
          </div>

          {/* Navigation */}
          <nav className="space-y-0.5">
            {NAV_ITEMS.map(({ id, labelKey, Icon }) => {
              const active = screen === id;
              const busy = runningScreens.has(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setScreen(id)}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium transition ${
                    active
                      ? "bg-white/[0.08] text-zinc-100"
                      : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 ${active ? "text-emerald-400" : "text-zinc-500"}`}
                    />
                    <span>{t(labelKey)}</span>
                  </span>
                  {busy && (
                    <span
                      title="Ação em andamento"
                      className="h-2 w-2 animate-pulse rounded-full bg-emerald-400"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Footer */}
        <div className="space-y-2 border-t border-white/[0.06] px-2 pt-3 text-[11px] text-zinc-500">
          <div className="flex items-center justify-between">
            <span>{t("app.language")}</span>
            <button
              type="button"
              onClick={toggleLang}
              title="Switch language / Trocar idioma"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-200"
            >
              <Languages className="h-3 w-3" />
              {i18n.language === "pt-BR" ? "PT-BR" : "EN"}
            </button>
          </div>
          <div className="text-[11px] leading-snug text-zinc-500">
            {t("app.madeBy")}{" "}
            <button
              type="button"
              onClick={() => api.openAllowedUrl("https://github.com/guinicolaci/")}
              className="font-medium text-zinc-300 underline-offset-2 transition hover:text-white hover:underline"
            >
              Guilherme Nicolaci
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content — ALL screens stay mounted so ongoing scans, repairs & removals continue when switching tabs */}
      <main className="flex-1 overflow-y-auto px-7 py-6">
        <div className={screen === "dashboard" ? "mx-auto max-w-6xl pb-8" : "hidden"}>
          <DashboardScreen onNavigate={setScreen} />
        </div>
        <div className={screen === "cleanup" ? "mx-auto max-w-6xl pb-8" : "hidden"}>
          <CleanupScreen />
        </div>
        <div className={screen === "disk" ? "h-full" : "hidden"}>
          <DiskAnalyzerScreen isVisible={screen === "disk"} />
        </div>
        <div className={screen === "startup" ? "mx-auto max-w-6xl pb-8" : "hidden"}>
          <StartupScreen />
        </div>
        <div className={screen === "debloat" ? "mx-auto max-w-6xl pb-8" : "hidden"}>
          <DebloatScreen />
        </div>
        <div className={screen === "power" ? "mx-auto max-w-6xl pb-8" : "hidden"}>
          <PowerAppearanceScreen />
        </div>
        <div className={screen === "laptop" ? "mx-auto max-w-6xl pb-8" : "hidden"}>
          <LaptopScreen onNavigate={setScreen} />
        </div>
        <div className={screen === "history" ? "mx-auto max-w-6xl pb-8" : "hidden"}>
          <HistoryScreen />
        </div>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ActivityProvider>
      <AppShell />
    </ActivityProvider>
  );
}
