import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppearanceProfileId,
  AuditEntry,
  BackupSummary,
  BeforeGamePlan,
  CanIDeleteAnswer,
  CleanupCategory,
  CleanupExecutionReport,
  CleanupPlan,
  CommandStreamEvent,
  DebloatActionResult,
  DiskScanProgress,
  DiskScanResult,
  InstalledProgram,
  LaptopDiagnostics,
  LiveMetrics,
  OneDriveStatus,
  PowerAndGamingState,
  ProcessItem,
  RemovableApp,
  RemovedAppRecord,
  StartupItem,
  SystemOverview,
  VisualEffectsState,
} from "../types/clearframe";

export const api = {
  // Overview
  getSystemOverview: () => invoke<SystemOverview>("get_system_overview"),
  getLiveMetrics: () => invoke<LiveMetrics>("get_live_metrics"),
  relaunchAsAdmin: (reason: string) => invoke<void>("relaunch_as_admin", { reason }),
  openInExplorer: (path: string) => invoke<void>("open_in_explorer", { path }),
  openRecycleBin: () => invoke<void>("open_recycle_bin"),
  openWindowsAppsSettings: () => invoke<void>("open_windows_apps_settings"),
  launchProgramUninstaller: (programId: string) =>
    invoke<{ success: boolean; message: string; command: string }>("launch_program_uninstaller", {
      programId,
    }),
  openAllowedUrl: (url: string) => invoke<void>("open_allowed_url", { url }),

  // Phase 1: Cleanup (Dry-Run Plan -> Execute by planId + itemIds)
  scanCleanup: (categories: CleanupCategory[], includeDev: boolean) =>
    invoke<CleanupPlan>("scan_cleanup", { categories, includeDev }),
  executeCleanupPlan: (planId: string, selectedItemIds: string[]) =>
    invoke<CleanupExecutionReport>("execute_cleanup_plan", {
      planId,
      selectedItemIds,
    }),

  // Phase 2: WinDirStat-style Disk Analyzer
  startDiskScan: (rootPath: string) => invoke<DiskScanResult>("start_disk_scan", { rootPath }),
  cancelDiskScan: (scanId: string) => invoke<void>("cancel_disk_scan", { scanId }),
  explainPath: (path: string) => invoke<CanIDeleteAnswer>("explain_path", { path }),
  trashScannedItem: (scanId: string, nodeId: string) =>
    invoke<{ success: boolean; message: string; path: string }>("trash_scanned_item", {
      scanId,
      nodeId,
    }),
  onDiskScanProgress: (cb: (p: DiskScanProgress) => void): Promise<UnlistenFn> =>
    listen<DiskScanProgress>("disk-scan-progress", (e) => cb(e.payload)),

  // Phase 3: Startup, Processes & Installed Programs
  listStartupItems: () => invoke<StartupItem[]>("list_startup_items"),
  toggleStartupItem: (id: string, enable: boolean) =>
    invoke<{ success: boolean; message: string; command: string }>("toggle_startup_item", {
      id,
      enable,
    }),
  listRunningProcesses: () => invoke<ProcessItem[]>("list_running_processes"),
  createBeforeGamePlan: (excludedNames: string[]) =>
    invoke<BeforeGamePlan>("create_before_game_plan", { excludedNames }),
  executeBeforeGamePlan: (planId: string, pids: number[]) =>
    invoke<{ closedCount: number; freedBytes: number; failures: string[] }>(
      "execute_before_game_plan",
      { planId, pids }
    ),
  listInstalledPrograms: () => invoke<InstalledProgram[]>("list_installed_programs"),

  // Phase 4: Native Apps Debloat & Reinstall
  listRemovableApps: () => invoke<RemovableApp[]>("list_removable_apps"),
  checkOneDriveStatus: () => invoke<OneDriveStatus>("check_onedrive_status"),
  removeNativeApp: (appId: string, createRestorePoint: boolean, force = false) =>
    invoke<DebloatActionResult>("remove_native_app", { appId, createRestorePoint, force }),
  listRemovedAppsHistory: () => invoke<RemovedAppRecord[]>("list_removed_apps_history"),
  reinstallRemovedApp: (recordId: string) =>
    invoke<DebloatActionResult>("reinstall_removed_app", { recordId }),

  // Phase 5: Power, Gaming & Appearance
  getPowerAndGamingState: () => invoke<PowerAndGamingState>("get_power_and_gaming_state"),
  setPowerPlan: (guid: string, createRestorePoint: boolean) =>
    invoke<{ success: boolean; command: string; message: string }>("set_power_plan", {
      guid,
      createRestorePoint,
    }),
  restorePowerDefaults: () =>
    invoke<{ success: boolean; command: string; message: string }>("restore_power_defaults"),
  getVisualEffectsState: () => invoke<VisualEffectsState>("get_visual_effects_state"),
  applyVisualEffects: (
    profile: AppearanceProfileId,
    custom: {
      transparency: boolean;
      windowAnimations: boolean;
      shadows: boolean;
      fontSmoothing: boolean;
      thumbnails: boolean;
      peekAndFade: boolean;
    },
    createRestorePoint: boolean
  ) =>
    invoke<{ success: boolean; needsExplorerRestart: boolean; message: string; command: string }>(
      "apply_visual_effects",
      { profile, custom, createRestorePoint }
    ),
  restoreVisualEffectsDefault: () =>
    invoke<{ success: boolean; needsExplorerRestart: boolean; message: string }>(
      "restore_visual_effects_default"
    ),
  restartExplorer: () => invoke<{ success: boolean; message: string }>("restart_explorer"),

  // Phase 6: Old Laptop Module
  getLaptopDiagnostics: () => invoke<LaptopDiagnostics>("get_laptop_diagnostics"),
  runSsdTrim: (driveLetter: string) =>
    invoke<{ success: boolean; command: string; output: string }>("run_ssd_trim", { driveLetter }),
  toggleHddService: (service: "WSearch" | "SysMain", enable: boolean, createRestorePoint: boolean) =>
    invoke<{ success: boolean; command: string; output: string }>("toggle_hdd_service", {
      service,
      enable,
      createRestorePoint,
    }),
  restoreLaptopServices: () =>
    invoke<{ success: boolean; output: string }>("restore_laptop_services"),
  setMaxProcessorState: (percent: number) =>
    invoke<{ success: boolean; command: string; message: string }>("set_max_processor_state", {
      percent,
    }),
  generateBatteryReport: () =>
    invoke<{ success: boolean; path: string; command: string }>("generate_battery_report"),
  runSystemRepairCommand: (kind: "sfc" | "dism") =>
    invoke<string>("run_system_repair_command", { kind }),
  onRepairCommandOutput: (cb: (e: CommandStreamEvent) => void): Promise<UnlistenFn> =>
    listen<CommandStreamEvent>("repair-command-output", (e) => cb(e.payload)),

  // Audit & Logs
  getAuditLogs: (limit: number) => invoke<AuditEntry[]>("get_audit_logs", { limit }),
  getBackupSummary: () => invoke<BackupSummary>("get_backup_summary"),
};
