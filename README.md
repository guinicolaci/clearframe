<div align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="Clearframe" width="84" height="84" />
  <h1>Clearframe</h1>
  <p>
    <strong>Fast, transparent, offline Windows maintenance and disk-analysis utility.</strong>
  </p>
  <p>
    Built with <a href="https://v2.tauri.app/">Tauri 2</a>, <strong>Rust</strong>, and <strong>React</strong> — under 2 MB installed, zero telemetry, zero placebo tweaks, and mandatory Dry-Run review before anything changes.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Windows-10%20%2F%2011%20(x64)-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Windows 10/11" />
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri 2" />
    <img src="https://img.shields.io/badge/Rust-2024-DEA584?style=flat-square&logo=rust&logoColor=black" alt="Rust" />
    <img src="https://img.shields.io/badge/License-MIT-10B981?style=flat-square" alt="MIT License" />
  </p>
</div>

<br />

<p align="center">
  <img src="docs/screenshots/overview.png" alt="Clearframe Overview" width="100%" />
</p>

---

## Why Clearframe?

Most Windows "cleaners" and "optimizers" are closed-source, bloated with background services, packed with fake metrics, or willing to break system files and security features in the name of dubious tweaks.

**Clearframe takes the opposite approach:**
- **Show everything before acting:** every cleanup runs as a **Dry-Run** first, listing exact paths, matched files, sizes, and commands.
- **Native speed, tiny footprint:** uses Windows' native WebView2 and a compiled Rust core (~1.8 MB installer, ~5.3 MB standalone `.exe`) with no background daemon.
- **Reversible by design:** creates automatic Windows Restore Points before system changes, backs up original Registry values, routes cautionary deletions to the Recycle Bin, and tracks removed native apps with one-click reinstall.
- **Zero network, zero telemetry:** strict offline Content Security Policy (`default-src 'self'`) and minimal Tauri capabilities (`core:default`).

---

## Screenshots & Features

### 1. Disk Map — Fast Native Folder Visualization
Map any drive (`C:\`, `D:\`, etc.) or specific folder in seconds. Every directory is recursively subdivided into proportional 3D-shaded cushion tiles, paired with a virtualized folder tree on the right.

- Click any block on the left to automatically expand and scroll to that exact folder on the right.
- Double-click any folder block to zoom in, with breadcrumb navigation back up.
- Inspect any path with **"Can I delete this?"** for a plain-language risk assessment.
- Move safe/cautionary items directly to the Windows Recycle Bin with **instant live tree pruning** (no rescan needed) and a quick **Open Recycle Bin** shortcut.

<p align="center">
  <img src="docs/screenshots/disk-map.png" alt="Clearframe Disk Map" width="100%" />
</p>

---

### 2. Safe Cleanup with Dry-Run & Exact File Preview
Inspect reclaimable space across **System**, **Graphics & Launchers**, and optional **Development** caches without touching a single file until you confirm.

- **System:** `%TEMP%`, `C:\Windows\Temp`, Windows Update download cache, Explorer thumbnails, old CBS/DISM logs, **Windows Recycle Bin** (with item preview), and **old `.exe`/`.msi` installers in Downloads (+30 days)** — showing the exact matched files before moving them to the Recycle Bin.
- **Graphics & Launchers:** DirectX (`D3DSCache`), NVIDIA (`DXCache`/`GLCache`/`ComputeCache`), and AMD shader caches (with honest notes on first-launch shader recompilation), launcher web caches/logs (Steam, Epic, Riot Client, Battle.net), and crash dumps (`CrashDumps`, `Minidump`, `MEMORY.DMP`).
- **Development (off by default):** `npm`, `pip`, and VS Code caches, plus read-only Docker storage detection pointing to `docker system prune`.

<p align="center">
  <img src="docs/screenshots/cleanup.png" alt="Clearframe Cleanup" width="100%" />
</p>

---

### 3. Live Overview & Selective "Free RAM"
Monitor CPU usage, memory consumption, active processes, and drive space in real time (1.5s lightweight polling via Rust `sysinfo`, zero shell spawning).

- Click **Free RAM** to inspect running background apps with **nothing pre-selected**.
- Every row clearly displays its **safety level** (`Safe` / `Caution`), **origin badge** (`Windows / Microsoft`, `Browser`, `Overlay / Communication`, `Peripheral / Driver`, `Third-Party App`), full executable path, and memory footprint.
- Core OS processes, drivers, and anti-cheats are hidden and strictly blocked.

<p align="center">
  <img src="docs/screenshots/free-ram.png" alt="Clearframe Free RAM Modal" width="100%" />
</p>

---

### 4. Additional Modules
| Module | What it does |
|---|---|
| **Startup & Processes** | Toggles boot entries cleanly via Windows' official `StartupApproved` Registry keys, lists live RAM/CPU consumers, and lets you launch official uninstallers or open Windows Installed Apps (`ms-settings:appsfeatures`). |
| **Native Apps** | Removes built-in Windows packages using official `winget` / `Remove-AppxPackage` commands. Automatically checks if `Documents`, `Desktop`, or `Pictures` are redirected inside **OneDrive** (warning you before removal, with an explicit *"Uninstall anyway"* override), warns before removing Xbox/Store components, creates a Restore Point, and logs every removal with a **Reinstall** button. |
| **Power & Appearance** | Switches Windows power plans via `powercfg` (keeping **Balanced** as the recommended default with an honest heat/power note on High Performance), displays **Game Mode** and **HAGS** status, and provides an interactive **Windows Appearance & Performance** panel (*Best performance*, *Balanced*, *Best quality*, *Custom*) with automatic backup & one-click restore. |
| **Diagnostics** | Checks real bottlenecks: HDD vs. SSD detection (blocks defragmentation on SSDs and allows only `defrag /L` TRIM; offers reversible `WSearch`/`SysMain` toggles for HDDs), `< 15%` disk space and `≤ 8 GB` RAM warnings, pagefile health (never recommends disabling it), ACPI CPU temperature & `99%` max CPU thermal limit, `powercfg /batteryreport`, duplicate antivirus detection, live-streaming `sfc /scannow` & `DISM /RestoreHealth`, and links to official vendor driver pages. |
| **History & Logs** | Local append-only JSON Lines audit trail (`%LOCALAPPDATA%\Clearframe\audit.jsonl`) recording every Dry-Run scan, command, and outcome, plus quick access to restore saved backups. |

---

## How It Works Under the Hood

### 1. Rust-Validated Dry-Run Plan Architecture
The React frontend **never sends arbitrary file paths to delete**. Every destructive action follows a strict two-phase protocol enforced in Rust:

```text
  [React UI]  ──1. scan_cleanup()──▶  [Rust Backend]
                                           │
                                           ├─ Walks allowlisted cache roots (no symlinks)
                                           ├─ Classifies risk (Safe / Caution / Protected)
                                           ├─ Enforces inviolable denylist
                                           └─ Stores signed Dry-Run Plan (planId, 15m TTL)
                                           │
  [React UI]  ◀──2. CleanupPlan────────────┘
      │
      ├─ User inspects matched files & exact commands
      └─ Confirms selected item IDs
      │
  [React UI]  ──3. execute(planId, ids)──▶  [Rust Backend]
                                               │
                                               ├─ Validates planId & expiration (single-use)
                                               ├─ Rejects any Protected/Critical item
                                               ├─ Re-canonicalizes & checks reparse points
                                               ├─ Skips locked/in-use files safely
                                               ├─ Safe → remove | Caution → Windows Recycle Bin
                                               └─ Writes local JSONL audit entry
```

### 2. High-Speed Native Win32 Disk Scanner
Traditional cross-platform directory walkers issue extra `stat()` / `GetFileAttributesExW` syscalls per file, making full-drive scans slow on NTFS.

Clearframe's [disk scanner](src-tauri/src/disk/mod.rs) calls Windows' native **`FindFirstFileExW`** with **`FindExInfoBasic`** and **`FIND_FIRST_EX_LARGE_FETCH`**, combined with **`rayon`** parallel recursion across top-level directories:
- File sizes (`nFileSizeHigh`/`nFileSizeLow`) and attributes (including `FILE_ATTRIBUTE_REPARSE_POINT` to skip symlinks & NTFS junctions without looping) arrive in **a single batched kernel call per directory**.
- Folder sizes aggregate bottom-up in parallel up to 9 levels deep and render on a high-DPI HTML5 `<canvas>` using `d3-hierarchy`'s squarified treemap with Van Wijk-inspired 3D cushion shading.
- All UI tabs remain persistently mounted so running a Disk Map scan, cleanup, or `sfc /scannow` continues smoothly while you browse other sections.

### 3. Inviolable Denylist & Anti-Placebo Guarantees
Clearframe ships with unit-tested safety guards ([`src-tauri/src/safety/`](src-tauri/src/safety/)) that permanently block:
- **Core OS paths:** `System32`, `SysWOW64`, `WinSxS`, `Boot`, `EFI`, `WindowsApps`, `Windows Defender`, drive roots, and user profile roots.
- **Anti-cheat components:** Riot Vanguard (`vgk.sys`, `vgc.exe`), Easy Anti-Cheat, BattlEye, FACEIT, and others.
- **User progress & saves:** `Saved Games`, `Steam\userdata`, `My Games` saves, and `.sav` / `.save` / `.srm` files.
- **Path attacks:** parent directory traversal (`..`), symlinks, and NTFS junctions escaping an allowed root.

**What Clearframe intentionally refuses to include:**
- No Registry "cleaners"
- No forced RAM "flushers"
- Never disables Windows Defender or Windows Update
- Never disables the Windows pagefile
- Never defragments SSDs
- Never auto-downloads or auto-installs drivers

---

## Download & Installation

Grab the latest pre-built binaries from [**GitHub Releases**](https://github.com/guinicolaci/clearframe/releases):

- **Windows Installer (`~1.8 MB`):** `Clearframe_0.1.0_x64-setup.exe`
- **Portable Executable (`~5.3 MB`):** `clearframe.exe`

> [!NOTE]
> **Windows SmartScreen:** Because Clearframe is an independent open-source project without a paid EV code-signing certificate, Windows SmartScreen may show a warning on first launch. Click **More info → Run anyway**, or build it directly from source below.

---

## Building from Source

### Prerequisites (Windows 10/11 x64)
- [Node.js](https://nodejs.org/) 20+
- [Rust](https://rustup.rs/) (`stable-x86_64-pc-windows-msvc`)
- [Visual Studio 2022 Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (*Desktop development with C++*)

### Commands

```powershell
# 1. Install frontend dependencies
npm install

# 2. Run Rust safety/unit tests & Clippy
cd src-tauri
cargo test
cargo clippy --all-targets -- -D warnings
cd ..

# 3. Run in development mode
npm run tauri dev

# 4. Build production standalone .exe and NSIS installer
npm run tauri build
```

Release outputs are placed in:
- `src-tauri/target/release/clearframe.exe`
- `src-tauri/target/release/bundle/nsis/Clearframe_<version>_x64-setup.exe`

---

## Project Structure

```text
clearframe/
├── src/                        # React 19 + TypeScript + Tailwind CSS v4 frontend
│   ├── components/             # ClearframeLogo, RiskBadge, DryRunModal, ExplainDialog
│   ├── context/                # Persistent background-task activity indicators
│   ├── i18n/                   # English (default) and Portuguese (pt-BR) translations
│   ├── lib/                    # Typed Tauri IPC wrappers & formatters
│   └── screens/                # Overview, Cleanup, Disk Map, Startup, Native Apps, Power, Diagnostics, History
├── src-tauri/src/              # Rust backend
│   ├── safety/                 # Risk classifier, denylist, path/symlink guards, Dry-Run plans + unit tests
│   ├── cleaner/                # Temp, GPU shaders, launchers, Recycle Bin, Downloads installers
│   ├── disk/                   # Native Win32 FindFirstFileExW + Rayon parallel folder scanner
│   ├── startup/                # StartupApproved, live processes, installed programs & uninstallers
│   ├── apps/                   # Appx/winget debloat, OneDrive redirect guard, reinstall history
│   ├── system/                 # Elevation, Restore Points, hardware/SSD detection, powercfg, visual effects
│   ├── laptop/                 # Hardware bottleneck diagnostics, SSD TRIM, batteryreport, live sfc/DISM
│   ├── audit/                  # Local JSONL audit log & reversible backups store
│   └── commands/               # Thin validated Tauri IPC command handlers
├── docs/screenshots/           # Application screenshots
└── .github/workflows/ci.yml    # GitHub Actions CI (Vite/TS build, cargo test, cargo clippy)
```

---

## License

Released under the [MIT License](LICENSE). Made by [Guilherme Nicolaci](https://github.com/guinicolaci/).
