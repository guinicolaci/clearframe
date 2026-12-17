import { useState } from "react";
import { useTranslation } from "react-i18next";
import { motion, AnimatePresence } from "motion/react";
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

export default function App() {
  const { t, i18n } = useTranslation();
  const [screen, setScreen] = useState<ScreenId>("dashboard");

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
            <div>
              <div className="text-sm font-semibold tracking-tight text-zinc-100">
                {t("app.name")}
              </div>
              <div className="font-mono text-[10px] text-zinc-500">v0.1.0</div>
            </div>
          </div>

          {/* Navigation */}
          <nav className="space-y-0.5">
            {NAV_ITEMS.map(({ id, labelKey, Icon }) => {
              const active = screen === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setScreen(id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition ${
                    active
                      ? "bg-white/[0.08] text-zinc-100"
                      : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${active ? "text-emerald-400" : "text-zinc-500"}`}
                  />
                  <span>{t(labelKey)}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/[0.06] px-2 pt-3 text-[11px] text-zinc-500">
          <span>Clearframe</span>
          <button
            type="button"
            onClick={toggleLang}
            title="Trocar idioma / Switch language"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-200"
          >
            <Languages className="h-3 w-3" />
            {i18n.language === "pt-BR" ? "PT-BR" : "EN"}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto px-7 py-6">
        <AnimatePresence mode="wait">
          <motion.div
            key={screen}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.14, ease: "easeOut" }}
            className={screen === "disk" ? "h-full" : "mx-auto max-w-6xl pb-8"}
          >
            {screen === "dashboard" && <DashboardScreen onNavigate={setScreen} />}
            {screen === "cleanup" && <CleanupScreen />}
            {screen === "disk" && <DiskAnalyzerScreen />}
            {screen === "startup" && <StartupScreen />}
            {screen === "debloat" && <DebloatScreen />}
            {screen === "power" && <PowerAppearanceScreen />}
            {screen === "laptop" && <LaptopScreen onNavigate={setScreen} />}
            {screen === "history" && <HistoryScreen />}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
