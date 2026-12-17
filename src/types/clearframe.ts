export type RiskLevel = "safe" | "caution" | "critical";

export type CleanupCategory =
  | "system"
  | "gaming_gpu"
  | "launchers"
  | "crash_dumps"
  | "dev";

export type CleanupActionKind =
  | "delete_permanent"
  | "move_to_trash"
  | "empty_recycle_bin"
  | "blocked";

export interface MatchedFile {
  name: string;
  path: string;
  sizeBytes: number;
}

export interface CleanupTargetItem {
  id: string;
  name: string;
  category: CleanupCategory;
  description: string;
  explanation: string;
  consequence: string;
  paths: string[];
  matchedFiles: MatchedFile[];
  sizeBytes: number;
  fileCount: number;
  risk: RiskLevel;
  action: CleanupActionKind;
  defaultSelected: boolean;
  requiresAdmin: boolean;
  reversible: boolean;
  warning: string | null;
  commandPreview: string;
}

export interface CleanupPlan {
  planId: string;
  createdAt: string;
  expiresAt: string;
  dryRun: boolean;
  totalBytes: number;
  safeBytes: number;
  cautionBytes: number;
  items: CleanupTargetItem[];
}

export interface ExecutionItemResult {
  itemId: string;
  name: string;
  success: boolean;
  freedBytes: number;
  removedFiles: number;
  skippedLocked: number;
  message: string;
  commandExecuted: string;
}

export interface CleanupExecutionReport {
  planId: string;
  executedAt: string;
  totalFreedBytes: number;
  totalRemovedFiles: number;
  totalSkippedLocked: number;
  results: ExecutionItemResult[];
}

// --- Dashboard / System Overview ---

export interface DiskSummary {
  mountPoint: string;
  name: string;
  fileSystem: string;
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  freePercent: number;
  isSsd: boolean | null;
}

export interface LiveMetrics {
  cpuUsagePercent: number;
  ramTotalBytes: number;
  ramUsedBytes: number;
  ramUsagePercent: number;
  processCount: number;
  disks: DiskSummary[];
}

export interface SystemOverview {
  hostname: string;
  osVersion: string;
  cpuName: string;
  cpuCores: number;
  cpuUsagePercent: number;
  cpuGenerationHint: string;
  cpuIsModern: boolean;
  ramTotalBytes: number;
  ramUsedBytes: number;
  ramUsagePercent: number;
  isAdmin: boolean;
  disks: DiskSummary[];
  reclaimableEstimateBytes: number;
}

// --- Disk Analyzer (WinDirStat style) ---

export type FileCategory =
  | "video"
  | "games"
  | "archives"
  | "images"
  | "audio"
  | "documents"
  | "code"
  | "executables"
  | "system"
  | "other";

export interface DiskNode {
  id: string;
  name: string;
  path: string;
  isDir: boolean;
  sizeBytes: number;
  fileCount: number;
  category: FileCategory;
  risk: RiskLevel;
  children: DiskNode[];
}

export interface DiskScanProgress {
  scanId: string;
  scannedFiles: number;
  scannedDirs: number;
  scannedBytes: number;
  currentPath: string;
  done: boolean;
  cancelled: boolean;
}

export interface DiskScanResult {
  scanId: string;
  rootPath: string;
  totalBytes: number;
  totalFiles: number;
  totalDirs: number;
  skippedPermission: number;
  skippedReparsePoints: number;
  elapsedMs: number;
  root: DiskNode;
  topFolders: DiskNode[];
}

export interface CanIDeleteAnswer {
  path: string;
  name: string;
  risk: RiskLevel;
  canDelete: boolean;
  recommendedAction: "trash" | "blocked" | "manual";
  whatIsIt: string;
  riskReason: string;
  whatHappensIfDeleted: string;
}

// --- Startup & Processes ---

export type StartupSource = "registry_user" | "registry_machine" | "startup_folder" | "scheduled_task";
export type StartupImpact = "high" | "medium" | "low";

export interface StartupItem {
  id: string;
  name: string;
  command: string;
  source: StartupSource;
  enabled: boolean;
  impact: StartupImpact;
  risk: RiskLevel;
  category: string;
  explanation: string;
  consequence: string;
  isAntiCheat: boolean;
  requiresAdmin: boolean;
}

export interface ProcessItem {
  pid: number;
  name: string;
  exePath: string;
  sourceLabel: string;
  isWindowsComponent: boolean;
  memoryBytes: number;
  cpuPercent: number;
  category: "system" | "anticheat" | "launcher" | "overlay" | "browser" | "rgb_peripheral" | "app";
  risk: RiskLevel;
  canCloseInGameMode: boolean;
  isAntiCheat: boolean;
  explanation: string;
}

export interface InstalledProgram {
  id: string;
  name: string;
  publisher: string;
  version: string;
  estimatedSizeBytes: number;
  installDate: string;
  uninstallString: string;
  risk: RiskLevel;
  explanation: string;
}

export interface BeforeGamePlan {
  planId: string;
  createdAt: string;
  expiresAt: string;
  processes: ProcessItem[];
  estimatedRamBytes: number;
}

// --- Apps Debloat & Reinstall ---

export interface RemovableApp {
  id: string;
  name: string;
  packageName: string;
  wingetId: string | null;
  storeUrl: string | null;
  category: "microsoft_bloat" | "cloud" | "xbox" | "media" | "communication" | "other";
  installed: boolean;
  risk: RiskLevel;
  description: string;
  warning: string | null;
  blockedReason: string | null;
  removeCommand: string;
  reinstallCommand: string;
}

export interface OneDriveStatus {
  installed: boolean;
  redirectedFolders: string[];
  isBlocked: boolean;
  guidance: string;
}

export interface RemovedAppRecord {
  id: string;
  name: string;
  packageName: string;
  wingetId: string | null;
  storeUrl: string | null;
  removedAt: string;
  reinstallCommand: string;
  restorePointCreated: boolean;
}

export interface DebloatActionResult {
  success: boolean;
  commandExecuted: string;
  restorePointCreated: boolean;
  restorePointMessage: string;
  output: string;
}

// --- Power, Gaming & Appearance ---

export interface PowerPlanInfo {
  guid: string;
  name: string;
  kind: "balanced" | "high_performance" | "ultimate_performance" | "power_saver" | "other";
  active: boolean;
  recommended: boolean;
  warning: string | null;
}

export interface GamingSettingsStatus {
  gameModeEnabled: boolean;
  hagsEnabled: boolean;
  hagsSupported: boolean;
  gameModeExplanation: string;
  hagsExplanation: string;
}

export interface PowerAndGamingState {
  plans: PowerPlanInfo[];
  cpuName: string;
  cpuIsModern: boolean;
  cpuRecommendation: string;
  highPerformanceWarning: string;
  gaming: GamingSettingsStatus;
  hasBackup: boolean;
}

export type AppearanceProfileId = "performance" | "balanced" | "quality" | "custom";

export interface VisualEffectsState {
  profile: AppearanceProfileId;
  transparency: boolean;
  windowAnimations: boolean;
  shadows: boolean;
  fontSmoothing: boolean;
  thumbnails: boolean;
  peekAndFade: boolean;
  hasBackup: boolean;
}

// --- Old Laptop Module ---

export interface BottleneckFinding {
  id: string;
  severity: "high" | "medium" | "info";
  title: string;
  detail: string;
  honestImpact: string;
  actionId: string | null;
}

export interface BatteryHealth {
  present: boolean;
  chargePercent: number | null;
  designCapacityMwh: number | null;
  fullChargeCapacityMwh: number | null;
  healthPercent: number | null;
  cycleCount: number | null;
  reportPath: string | null;
}

export interface LaptopDiagnostics {
  isLaptop: boolean;
  cpuName: string;
  cpuTempCelsius: number | null;
  thermalWarning: boolean;
  ramTotalGb: number;
  lowRamWarning: boolean;
  pagefileAutoManaged: boolean;
  pagefileSummary: string;
  primaryDiskIsSsd: boolean | null;
  primaryDiskFreePercent: number;
  lowDiskSpaceWarning: boolean;
  windowsSearchRunning: boolean;
  sysMainRunning: boolean;
  maxProcessorStateAc: number | null;
  antivirusNames: string[];
  duplicateAntivirusWarning: boolean;
  battery: BatteryHealth;
  findings: BottleneckFinding[];
  driverVendorLinks: { vendor: string; label: string; url: string }[];
}

export interface CommandStreamEvent {
  jobId: string;
  line: string;
  isError: boolean;
  done: boolean;
  exitCode: number | null;
}

// --- Audit & Logs ---

export interface AuditEntry {
  id: string;
  timestamp: string;
  module: string;
  action: string;
  command: string;
  risk: RiskLevel;
  dryRun: boolean;
  success: boolean;
  details: string;
  reversible: boolean;
}

export interface BackupSummary {
  hasPowerBackup: boolean;
  hasVisualsBackup: boolean;
  hasLaptopServicesBackup: boolean;
  removedAppsCount: number;
  logFilePath: string;
}
