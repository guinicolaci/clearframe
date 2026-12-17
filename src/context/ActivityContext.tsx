import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { ScreenId } from "../screens/DashboardScreen";

interface ActivityContextValue {
  runningScreens: Set<ScreenId>;
  setTaskRunning: (screen: ScreenId, running: boolean) => void;
}

const ActivityContext = createContext<ActivityContextValue>({
  runningScreens: new Set(),
  setTaskRunning: () => {},
});

export function ActivityProvider({ children }: { children: ReactNode }) {
  const [runningScreens, setRunningScreens] = useState<Set<ScreenId>>(new Set());

  const setTaskRunning = useCallback((screen: ScreenId, running: boolean) => {
    setRunningScreens((prev) => {
      const has = prev.has(screen);
      if (running && has) return prev;
      if (!running && !has) return prev;
      const next = new Set(prev);
      if (running) next.add(screen);
      else next.delete(screen);
      return next;
    });
  }, []);

  return (
    <ActivityContext.Provider value={{ runningScreens, setTaskRunning }}>
      {children}
    </ActivityContext.Provider>
  );
}

export function useActivity() {
  return useContext(ActivityContext);
}
