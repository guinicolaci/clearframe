import { useState } from "react";
import { useTranslation } from "react-i18next";
import { motion, AnimatePresence } from "motion/react";
import {
  LayoutDashboard,
  Sparkles,
  PieChart,
  Rocket,
  Boxes,
  Zap,
  Laptop,
  ScrollText,
  ShieldCheck,
  WifiOff,
  Languages,
} from "lucide-react";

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
  { id: "cleanup", labelKey: "nav.cleanup", Icon: Sparkles },
  { id: "disk", labelKey: "nav.disk", Icon: PieChart },
  { id: "startup", labelKey: "nav.startup", Icon: Rocket },
  { id: "debloat", labelKey: "nav.debloat", Icon: Boxes },
  { id: "power", labelKey: "nav.power", Icon: Zap },
  { id: "laptop", labelKey: "nav.laptop", Icon: Laptop },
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
    <div className="flex h-screen w-screen overflow-hidden bg-[#09090b] text-zinc-100">
      {/* Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col justify-between border-r border-zinc-800/80 bg-[#0c0c0f] p-4">
        <div className="space-y-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5 px-2 pt-1">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-zinc-100">
                {t("app.name")}
              </div>
              <div className="text-[10px] text-zinc-500">v0.1.0 · Open Source</div>
            </div>
          </div>

          {/* Navigation */}
          <nav className="space-y-1">
            {NAV_ITEMS.map(({ id, labelKey, Icon }) => {
              const active = screen === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setScreen(id)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                    active
                      ? "bg-zinc-800/90 text-zinc-100 shadow-sm"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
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

        {/* Trust footer */}
        <div className="space-y-2 border-t border-zinc-800/80 pt-3 text-[11px] text-zinc-400">
          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-1.5 text-emerald-300">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>{t("app.offlineBadge")}</span>
          </div>
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] text-zinc-500">{t("app.dryRunActive")}</span>
            <button
              type="button"
              onClick={toggleLang}
              title="Trocar idioma / Switch language"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            >
              <Languages className="h-3 w-3" />
              {i18n.language === "pt-BR" ? "PT-BR" : "EN"}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto px-7 py-6">
        <AnimatePresence mode="wait">
          <motion.div
            key={screen}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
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
