import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useVirtualizer } from "@tanstack/react-virtual";
import { hierarchy, treemap, treemapSquarify, type HierarchyRectangularNode } from "d3-hierarchy";
import {
  HardDrive,
  Search,
  Square,
  Folder,
  File,
  ChevronRight,
  ChevronDown,
  FolderOpen,
  Copy,
  Check,
  HelpCircle,
  Trash2,
  ArrowLeft,
} from "lucide-react";
import { api } from "../lib/tauri";
import { formatBytes } from "../lib/format";
import { useActivity } from "../context/ActivityContext";
import type {
  CanIDeleteAnswer,
  DiskNode,
  DiskScanProgress,
  DiskScanResult,
  FileCategory,
} from "../types/clearframe";
import { RiskBadge } from "../components/RiskBadge";
import { ExplainDialog } from "../components/ExplainDialog";

const CATEGORY_COLORS: Record<
  FileCategory,
  { fill: string; hi: string; lo: string; label: string }
> = {
  video: { fill: "#d92672", hi: "#ff85bd", lo: "#590b2d", label: "Vídeos" },
  games: { fill: "#14a36d", hi: "#74f2be", lo: "#063b26", label: "Jogos" },
  archives: { fill: "#d98216", hi: "#ffd46b", lo: "#573004", label: "Compactados" },
  images: { fill: "#0ea5c6", hi: "#82ecff", lo: "#063d4a", label: "Imagens" },
  audio: { fill: "#9333ea", hi: "#dd9eff", lo: "#380f61", label: "Áudio" },
  documents: { fill: "#2563eb", hi: "#85b8ff", lo: "#0d255c", label: "Documentos" },
  code: { fill: "#0891b2", hi: "#6eedfb", lo: "#053340", label: "Código" },
  executables: { fill: "#ea580c", hi: "#ffb278", lo: "#5c2004", label: "Executáveis" },
  system: { fill: "#4f6d9a", hi: "#a3bfe8", lo: "#1c2a3f", label: "Sistema" },
  other: { fill: "#6d5dfc", hi: "#bfb8ff", lo: "#261f63", label: "Outros" },
};

const FOLDER_PALETTE = [
  { fill: "#c23b4e", hi: "#ff909f", lo: "#4d121b" },
  { fill: "#1a9e6a", hi: "#78f2be", lo: "#083d27" },
  { fill: "#2a75d3", hi: "#87bcff", lo: "#0e2c52" },
  { fill: "#c78b14", hi: "#ffe27a", lo: "#4d3404" },
  { fill: "#8c35d6", hi: "#d89cff", lo: "#341054" },
  { fill: "#1397a8", hi: "#7aedfa", lo: "#063940" },
  { fill: "#c95322", hi: "#ffb08a", lo: "#4f1d09" },
  { fill: "#5a9c1f", hi: "#b8f280", lo: "#213b08" },
  { fill: "#be2e85", hi: "#ff88cf", lo: "#4f0e35" },
];

function getCushionColors(node: DiskNode) {
  if (node.category !== "other") {
    return CATEGORY_COLORS[node.category];
  }
  let hash = 0;
  for (let i = 0; i < node.name.length; i++) {
    hash = (hash * 31 + node.name.charCodeAt(i)) | 0;
  }
  return FOLDER_PALETTE[Math.abs(hash) % FOLDER_PALETTE.length];
}

interface NestedLeafNode extends DiskNode {
  /** Original parent folder (used when double-clicking a file/remainder to zoom in) */
  realNode: DiskNode;
  zoomTarget?: DiskNode;
}

/**
 * Builds a true recursive nested treemap hierarchy (up to depth 4) so every major folder
 * (Users, Riot Games, Windows, Program Files, etc.) is subdivided into all its proportional
 * subfolders and heavy files, while rolling microscopic sub-0.06% specks cleanly into each
 * folder's remainder block so the canvas never turns into black pixel noise.
 */
function buildNestedTree(
  node: DiskNode,
  rootTotal: number,
  depth = 0,
  maxDepth = 8
): NestedLeafNode {
  const minBranchBytes = rootTotal * 0.0005; // 0.05% of current view

  if (!node.isDir || node.children.length === 0 || depth >= maxDepth || node.sizeBytes < minBranchBytes * 2) {
    return {
      ...node,
      children: [],
      realNode: node,
      zoomTarget: node.isDir && node.children.length > 0 ? node : undefined,
    };
  }

  const childrenOut: NestedLeafNode[] = [];
  let accountedBytes = 0;

  for (const child of node.children) {
    if (child.sizeBytes >= minBranchBytes) {
      childrenOut.push(buildNestedTree(child, rootTotal, depth + 1, maxDepth));
      accountedBytes += child.sizeBytes;
    }
  }

  // If no child passed the threshold, render this folder itself as one crisp leaf block
  if (childrenOut.length === 0) {
    return {
      ...node,
      children: [],
      realNode: node,
      zoomTarget: node.children.length > 0 ? node : undefined,
    };
  }

  // Preserve exact proportional folder size by representing unlisted smaller files/subfolders
  const remainder = Math.max(0, node.sizeBytes - accountedBytes);
  if (remainder >= minBranchBytes) {
    childrenOut.push({
      id: `${node.id}_rest`,
      name: `${node.name} (demais arquivos)`,
      path: node.path,
      isDir: false,
      sizeBytes: remainder,
      fileCount: node.fileCount,
      category: node.category,
      risk: node.risk,
      children: [],
      realNode: node,
      zoomTarget: node,
    });
  }

  return {
    ...node,
    children: childrenOut,
    realNode: node,
    zoomTarget: node,
  };
}

interface FlatTreeRow {
  node: DiskNode;
  depth: number;
  hasChildren: boolean;
}

function findNodeById(root: DiskNode, targetId: string): DiskNode | null {
  if (root.id === targetId) return root;
  for (const child of root.children) {
    const found = findNodeById(child, targetId);
    if (found) return found;
  }
  return null;
}

/** Instantly removes a trashed node and updates every ancestor's size & file count without rescanning. */
function pruneNodeFromTree(
  node: DiskNode,
  targetId: string
): { node: DiskNode | null; removedBytes: number; removedFiles: number } {
  if (node.id === targetId) {
    return { node: null, removedBytes: node.sizeBytes, removedFiles: node.fileCount };
  }
  if (!node.children || node.children.length === 0) {
    return { node, removedBytes: 0, removedFiles: 0 };
  }

  let removedBytes = 0;
  let removedFiles = 0;
  let changed = false;
  const nextChildren: DiskNode[] = [];

  for (const child of node.children) {
    const res = pruneNodeFromTree(child, targetId);
    if (res.removedBytes > 0 || res.node === null) {
      changed = true;
      removedBytes += res.removedBytes;
      removedFiles += res.removedFiles;
    }
    if (res.node !== null) {
      nextChildren.push(res.node);
    }
  }

  if (!changed) {
    return { node, removedBytes: 0, removedFiles: 0 };
  }

  nextChildren.sort((a, b) => b.sizeBytes - a.sizeBytes);
  return {
    node: {
      ...node,
      sizeBytes: Math.max(0, node.sizeBytes - removedBytes),
      fileCount: Math.max(0, node.fileCount - removedFiles),
      children: nextChildren,
    },
    removedBytes,
    removedFiles,
  };
}

function findAncestorPath(root: DiskNode, targetId: string): string[] | null {
  if (root.id === targetId) return [root.id];
  for (const child of root.children) {
    const sub = findAncestorPath(child, targetId);
    if (sub) return [root.id, ...sub];
  }
  return null;
}

function flattenTree(
  root: DiskNode,
  expanded: Set<string>,
  depth = 0,
  out: FlatTreeRow[] = []
): FlatTreeRow[] {
  const hasChildren = root.isDir && root.children.length > 0;
  out.push({ node: root, depth, hasChildren });
  if (hasChildren && expanded.has(root.id)) {
    for (const child of root.children) {
      flattenTree(child, expanded, depth + 1, out);
    }
  }
  return out;
}

interface DiskAnalyzerScreenProps {
  isVisible: boolean;
}

export function DiskAnalyzerScreen({ isVisible }: DiskAnalyzerScreenProps) {
  const { t } = useTranslation();
  const { setTaskRunning } = useActivity();
  const { data: overview } = useQuery({
    queryKey: ["system-overview"],
    queryFn: api.getSystemOverview,
  });

  const [targetPath, setTargetPath] = useState("C:\\");
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<DiskScanProgress | null>(null);
  const [result, setResult] = useState<DiskScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [zoomStack, setZoomStack] = useState<DiskNode[]>([]);
  const [selectedNode, setSelectedNode] = useState<DiskNode | null>(null);
  const [hoveredNode, setHoveredNode] = useState<{
    node: DiskNode;
    x: number;
    y: number;
  } | null>(null);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [scrollTargetId, setScrollTargetId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [explainAnswer, setExplainAnswer] = useState<CanIDeleteAnswer | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 680, height: 460 });
  const listParentRef = useRef<HTMLDivElement | null>(null);

  // Sync running indicator in sidebar
  useEffect(() => {
    setTaskRunning("disk", scanning);
  }, [scanning, setTaskRunning]);

  // Persistent progress listener (stays active even while viewing other tabs)
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    api.onDiskScanProgress((p) => {
      setProgress(p);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // Measure canvas wrapper safely (ignore 0x0 while tab is hidden)
  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width >= 100 && rect.height >= 100) {
        setCanvasSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    if (isVisible) measure();
    const obs = new ResizeObserver((entries) => {
      for (const e of entries) {
        if (e.contentRect.width >= 100 && e.contentRect.height >= 100) {
          setCanvasSize({
            width: Math.floor(e.contentRect.width),
            height: Math.floor(e.contentRect.height),
          });
        }
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [result, isVisible]);

  const currentZoomNode =
    zoomStack.length > 0 ? zoomStack[zoomStack.length - 1] : result?.root ?? null;

  // Build true recursive nested Cushion Treemap layout (up to depth 8 so AppData\Local\... subdivides!)
  const treemapRoot = useMemo<HierarchyRectangularNode<NestedLeafNode> | null>(() => {
    if (!currentZoomNode || currentZoomNode.sizeBytes === 0) return null;
    const nested = buildNestedTree(currentZoomNode, currentZoomNode.sizeBytes, 0, 8);

    const h = hierarchy<NestedLeafNode>(nested, (d) =>
      d.children && d.children.length > 0 ? (d.children as NestedLeafNode[]) : null
    )
      .sum((d) => (d.children && d.children.length > 0 ? 0 : Math.max(1, d.sizeBytes)))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

    const tm = treemap<NestedLeafNode>()
      .tile(treemapSquarify)
      .size([canvasSize.width, canvasSize.height])
      .paddingOuter(0)
      .paddingInner(0)
      .round(true);

    return tm(h);
  }, [currentZoomNode, canvasSize]);

  const layoutLeaves = useMemo(() => (treemapRoot ? treemapRoot.leaves() : []), [treemapRoot]);

  // Paint nested Cushion Treemap (3D radial pillow gradient per leaf + subtle folder group borders)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !treemapRoot || !isVisible) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasSize.width * dpr;
    canvas.height = canvasSize.height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#0a0a0c";
    ctx.fillRect(0, 0, canvasSize.width, canvasSize.height);

    // 1. Paint every leaf with 3D Cushion Treemap shading (zero white clutter borders)
    for (const leaf of layoutLeaves) {
      const w = leaf.x1 - leaf.x0;
      const h = leaf.y1 - leaf.y0;
      if (w < 1 || h < 1) continue;

      const d = leaf.data;
      const real = d.realNode;
      const isDirectSelected = selectedNode !== null && selectedNode.id === real.id;
      const isHovered = hoveredNode?.node.id === d.id;
      const pal = getCushionColors(real);

      if (w >= 4 && h >= 4) {
        const cx = leaf.x0 + w * 0.35;
        const cy = leaf.y0 + h * 0.33;
        const r = Math.max(w, h) * 0.85;
        const grad = ctx.createRadialGradient(
          cx,
          cy,
          Math.max(1, r * 0.04),
          cx,
          cy,
          Math.max(2, r)
        );
        grad.addColorStop(0, pal.hi);
        grad.addColorStop(0.45, pal.fill);
        grad.addColorStop(1, pal.lo);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = pal.fill;
      }
      ctx.fillRect(leaf.x0, leaf.y0, w, h);

      // Subtle dark inner hairline for cushion separation
      if (w >= 3 && h >= 3) {
        ctx.strokeStyle = "rgba(0,0,0,0.34)";
        ctx.lineWidth = 0.75;
        ctx.strokeRect(leaf.x0 + 0.375, leaf.y0 + 0.375, w - 0.75, h - 0.75);
      }

      if (isDirectSelected) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.strokeRect(leaf.x0 + 1, leaf.y0 + 1, Math.max(0, w - 2), Math.max(0, h - 2));
      } else if (isHovered) {
        ctx.strokeStyle = "rgba(255,255,255,0.85)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(leaf.x0 + 0.75, leaf.y0 + 0.75, Math.max(0, w - 1.5), Math.max(0, h - 1.5));
      }

      // Crisp label on readable blocks
      if (w > 64 && h > 22) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(leaf.x0 + 4, leaf.y0 + 2, w - 8, h - 4);
        ctx.clip();
        ctx.shadowColor = "rgba(0,0,0,0.85)";
        ctx.shadowBlur = 3;
        ctx.fillStyle = "#ffffff";
        ctx.font = "600 10.5px Inter, Segoe UI, sans-serif";
        ctx.fillText(d.name, leaf.x0 + 5, leaf.y0 + 13);
        if (h > 32) {
          ctx.fillStyle = "rgba(255,255,255,0.88)";
          ctx.font = "10px Consolas, monospace";
          ctx.fillText(formatBytes(d.sizeBytes), leaf.x0 + 5, leaf.y0 + 25);
        }
        ctx.restore();
      }
    }

    // 2. If a non-root parent folder is selected, draw ONE clean outer border around its cluster
    if (selectedNode && selectedNode.isDir && selectedNode.id !== currentZoomNode?.id) {
      const match = treemapRoot
        .descendants()
        .find((n) => n.data.realNode.id === selectedNode.id && n.depth > 0);
      if (match) {
        const mw = match.x1 - match.x0;
        const mh = match.y1 - match.y0;
        if (mw >= 4 && mh >= 4) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          ctx.strokeRect(match.x0 + 1, match.y0 + 1, mw - 2, mh - 2);
        }
      }
    }
  }, [treemapRoot, layoutLeaves, canvasSize, selectedNode, hoveredNode, isVisible]);

  const hitTestLeaf = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    for (let i = layoutLeaves.length - 1; i >= 0; i--) {
      const l = layoutLeaves[i];
      if (x >= l.x0 && x <= l.x1 && y >= l.y0 && y <= l.y1) {
        return { leaf: l, x, y };
      }
    }
    return null;
  };

  const flatRows = useMemo(() => {
    if (!currentZoomNode) return [];
    return flattenTree(currentZoomNode, expandedIds);
  }, [currentZoomNode, expandedIds]);

  const rowVirtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => 34,
    overscan: 12,
  });

  // When a block is clicked on the left treemap, automatically scroll the right-hand tree to it!
  useEffect(() => {
    if (!scrollTargetId) return;
    const idx = flatRows.findIndex((r) => r.node.id === scrollTargetId);
    if (idx >= 0) {
      rowVirtualizer.scrollToIndex(idx, { align: "center" });
      setScrollTargetId(null);
    }
  }, [scrollTargetId, flatRows, rowVirtualizer]);

  const selectAndRevealInTree = (node: DiskNode) => {
    setSelectedNode(node);
    if (currentZoomNode) {
      const chain = findAncestorPath(currentZoomNode, node.id);
      if (chain && chain.length > 0) {
        setExpandedIds((prev) => {
          const next = new Set(prev);
          // Expand all ancestors (and the clicked folder itself if it has children)
          for (const id of chain) {
            next.add(id);
          }
          return next;
        });
        setScrollTargetId(node.id);
      }
    }
  };

  const handleStartScan = async (overridePath?: string) => {
    const pathToScan = (overridePath ?? targetPath).trim();
    if (!pathToScan) return;
    setTargetPath(pathToScan);
    setScanning(true);
    setError(null);
    setActionMsg(null);
    setProgress(null);
    try {
      const res = await api.startDiskScan(pathToScan);
      setResult(res);
      setZoomStack([res.root]);
      setSelectedNode(null);
      setExpandedIds(new Set([res.root.id]));
    } catch (e) {
      setError(String(e));
    } finally {
      setScanning(false);
    }
  };

  const handleCancel = async () => {
    if (progress?.scanId) {
      await api.cancelDiskScan(progress.scanId);
    }
  };

  const handleExplain = async (node: DiskNode) => {
    try {
      const ans = await api.explainPath(node.path);
      setExplainAnswer(ans);
    } catch (e) {
      setError(String(e));
    }
  };

  const handleMoveToTrash = async (node: DiskNode) => {
    if (!result || node.risk === "critical") return;
    const confirmed = window.confirm(
      `Enviar para a Lixeira do Windows?\n\n${node.path}\nTamanho: ${formatBytes(node.sizeBytes)}\n\nO item poderá ser restaurado na Lixeira.`
    );
    if (!confirmed) return;
    try {
      const res = await api.trashScannedItem(result.scanId, node.id);
      setActionMsg(`${res.message} (${formatBytes(node.sizeBytes)} removidos do mapa).`);
      setExplainAnswer(null);
      setHoveredNode(null);

      // Instantly prune the deleted item from the treemap and right-hand tree
      const pruned = pruneNodeFromTree(result.root, node.id);
      if (pruned.node) {
        const updatedRoot = pruned.node;
        setResult((prev) =>
          prev
            ? {
                ...prev,
                root: updatedRoot,
                totalBytes: updatedRoot.sizeBytes,
                totalFiles: Math.max(0, prev.totalFiles - pruned.removedFiles),
              }
            : prev
        );
        setZoomStack((prev) => {
          const rebuilt = prev
            .map((z) => findNodeById(updatedRoot, z.id))
            .filter((z): z is DiskNode => z !== null);
          return rebuilt.length > 0 ? rebuilt : [updatedRoot];
        });
        setSelectedNode(null);
      }
    } catch (e) {
      setError(String(e));
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyPath = async (p: string) => {
    try {
      await navigator.clipboard.writeText(p);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const baseSize = currentZoomNode?.sizeBytes || 1;

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.06] pb-3.5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">{t("disk.title")}</h1>
          <p className="text-xs text-zinc-400">{t("disk.subtitle")}</p>
        </div>

        <button
          type="button"
          onClick={() => api.openRecycleBin()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111115] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
        >
          <Trash2 className="h-3.5 w-3.5 text-zinc-400" />
          {t("disk.openTrash")}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(overview?.disks ?? []).map((d) => (
          <button
            key={d.mountPoint}
            type="button"
            onClick={() => handleStartScan(d.mountPoint)}
            disabled={scanning}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs transition ${
              targetPath.toUpperCase() === d.mountPoint.toUpperCase()
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-white/[0.08] bg-[#111115] text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" />
            {d.mountPoint}
          </button>
        ))}
        <input
          type="text"
          value={targetPath}
          onChange={(e) => setTargetPath(e.target.value)}
          placeholder={t("disk.placeholder")}
          className="w-56 rounded-lg border border-white/[0.08] bg-[#111115] px-3 py-1.5 font-mono text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
        />
        {!scanning ? (
          <button
            type="button"
            onClick={() => handleStartScan()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white"
          >
            <Search className="h-3.5 w-3.5" />
            {t("disk.analyze")}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleCancel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
          >
            <Square className="h-3 w-3 fill-current" />
            {t("disk.cancel")}
          </button>
        )}
      </div>

      {scanning && (
        <div className="rounded-lg border border-white/[0.08] bg-[#111115] p-3 text-xs">
          <div className="flex items-center justify-between text-zinc-200">
            <span className="font-medium">
              Calculando pastas em paralelo...{" "}
              {progress
                ? `${progress.scannedDirs.toLocaleString("pt-BR")} pastas · ${progress.scannedFiles.toLocaleString("pt-BR")} arquivos · ${formatBytes(progress.scannedBytes)}`
                : "Iniciando..."}
            </span>
            <span className="text-[11px] text-zinc-500">
              Você pode navegar em outras abas enquanto continua
            </span>
          </div>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-zinc-800">
            <div className="h-full w-1/3 animate-pulse rounded-full bg-emerald-400" />
          </div>
          {progress?.currentPath && (
            <div className="mt-1.5 truncate font-mono text-[11px] text-zinc-500">
              {progress.currentPath}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {actionMsg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {actionMsg}
        </div>
      )}

      {result && currentZoomNode ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111115] px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-1">
              {zoomStack.length > 1 && (
                <button
                  type="button"
                  onClick={() => setZoomStack((prev) => prev.slice(0, -1))}
                  className="mr-1 inline-flex items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
                >
                  <ArrowLeft className="h-3 w-3" />
                  Voltar
                </button>
              )}
              {zoomStack.map((z, idx) => (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => setZoomStack((prev) => prev.slice(0, idx + 1))}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] text-zinc-300 hover:bg-zinc-800"
                >
                  {idx > 0 && <span className="text-zinc-600">/</span>}
                  <span>{z.name}</span>
                </button>
              ))}
              <span className="ml-2 font-mono text-[11px] text-zinc-500">
                {formatBytes(currentZoomNode.sizeBytes)} · {(result.elapsedMs / 1000).toFixed(2)}s
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-zinc-400">
              {(
                Object.entries(CATEGORY_COLORS) as [
                  FileCategory,
                  { fill: string; hi: string; lo: string; label: string },
                ][]
              )
                .slice(0, 7)
                .map(([key, cfg]) => (
                  <span key={key} className="inline-flex items-center gap-1">
                    <span
                      className="inline-block h-2 w-2 rounded-xs"
                      style={{ backgroundColor: cfg.fill }}
                    />
                    {t(`disk.cats.${key}`, { defaultValue: cfg.label })}
                  </span>
                ))}
            </div>
          </div>

          <div className="grid min-h-[420px] flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
            {/* LEFT: Nested Cushion Treemap */}
            <div
              ref={canvasWrapRef}
              className="relative min-h-[360px] overflow-hidden rounded-xl border border-white/[0.07] bg-[#0a0a0c] lg:col-span-7"
            >
              <canvas
                ref={canvasRef}
                style={{ width: canvasSize.width, height: canvasSize.height }}
                className="block cursor-pointer"
                onMouseMove={(e) => {
                  const hit = hitTestLeaf(e.clientX, e.clientY);
                  if (hit) {
                    setHoveredNode({ node: hit.leaf.data, x: hit.x, y: hit.y });
                  } else {
                    setHoveredNode(null);
                  }
                }}
                onMouseLeave={() => setHoveredNode(null)}
                onClick={(e) => {
                  const hit = hitTestLeaf(e.clientX, e.clientY);
                  if (hit) {
                    selectAndRevealInTree(hit.leaf.data.realNode);
                  }
                }}
                onDoubleClick={(e) => {
                  const hit = hitTestLeaf(e.clientX, e.clientY);
                  if (!hit) return;
                  const target =
                    hit.leaf.data.zoomTarget ?? hit.leaf.parent?.data.realNode;
                  if (target && target.id !== currentZoomNode.id && target.children.length > 0) {
                    setZoomStack((prev) => [...prev, target]);
                    setExpandedIds((prev) => new Set(prev).add(target.id));
                    setSelectedNode(target);
                  }
                }}
              />

              {hoveredNode && (
                <div
                  className="pointer-events-none absolute z-20 max-w-xs rounded-lg border border-zinc-700 bg-zinc-950/95 px-3 py-2 text-xs shadow-xl"
                  style={{
                    left: Math.min(hoveredNode.x + 12, Math.max(8, canvasSize.width - 260)),
                    top: Math.min(hoveredNode.y + 12, Math.max(8, canvasSize.height - 90)),
                  }}
                >
                  <div className="truncate font-semibold text-zinc-100">
                    {hoveredNode.node.name}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
                    {hoveredNode.node.path}
                  </div>
                  <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-emerald-300">
                    <span>{formatBytes(hoveredNode.node.sizeBytes)}</span>
                    <span>{((hoveredNode.node.sizeBytes / baseSize) * 100).toFixed(2)}%</span>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT: Virtualized Folder Tree */}
            <div className="flex min-h-[360px] flex-col overflow-hidden rounded-xl border border-white/[0.07] bg-[#111115] lg:col-span-5">
              <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-2.5 text-xs font-medium text-zinc-300">
                <span>{t("disk.foldersBySize")}</span>
                <span className="font-mono text-[11px] text-zinc-500">
                  {flatRows.length} {t("disk.items")}
                </span>
              </div>
              <div ref={listParentRef} className="flex-1 overflow-y-auto">
                <div
                  style={{
                    height: `${rowVirtualizer.getTotalSize()}px`,
                    width: "100%",
                    position: "relative",
                  }}
                >
                  {rowVirtualizer.getVirtualItems().map((vRow) => {
                    const row = flatRows[vRow.index];
                    const n = row.node;
                    const pct = Math.min(100, (n.sizeBytes / baseSize) * 100);
                    const isSelected = selectedNode?.id === n.id;
                    const color = getCushionColors(n).fill;

                    return (
                      <div
                        key={vRow.key}
                        style={{
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: "100%",
                          height: `${vRow.size}px`,
                          transform: `translateY(${vRow.start}px)`,
                        }}
                        onClick={() => setSelectedNode(n)}
                        onDoubleClick={() => {
                          if (n.isDir && n.children.length > 0) {
                            setZoomStack((prev) => [...prev, n]);
                            setExpandedIds((prev) => new Set(prev).add(n.id));
                          }
                        }}
                        className={`flex cursor-pointer items-center gap-1.5 border-b border-white/[0.03] px-2.5 text-xs transition ${
                          isSelected ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
                        }`}
                      >
                        <div
                          style={{ paddingLeft: `${row.depth * 14}px` }}
                          className="flex min-w-0 flex-1 items-center gap-1.5"
                        >
                          {row.hasChildren ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleExpand(n.id);
                              }}
                              className="rounded p-0.5 text-zinc-400 hover:bg-zinc-700"
                            >
                              {expandedIds.has(n.id) ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="inline-block w-4" />
                          )}
                          {n.isDir ? (
                            <Folder className="h-3.5 w-3.5 shrink-0" style={{ color }} />
                          ) : (
                            <File className="h-3.5 w-3.5 shrink-0" style={{ color }} />
                          )}
                          <span className="truncate text-zinc-200" title={n.path}>
                            {n.name}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <div className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-zinc-800 sm:block">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${pct}%`, backgroundColor: color }}
                            />
                          </div>
                          <span className="w-16 text-right font-mono text-[11px] text-zinc-300 tabular-nums">
                            {formatBytes(n.sizeBytes)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {selectedNode && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#111115] px-4 py-3 text-xs">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold text-zinc-100">{selectedNode.name}</span>
                  <RiskBadge risk={selectedNode.risk} compact />
                  <span className="font-mono text-zinc-300 tabular-nums">
                    {formatBytes(selectedNode.sizeBytes)}
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">
                  {selectedNode.path}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => api.openInExplorer(selectedNode.path)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-800"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  {t("disk.explorer")}
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyPath(selectedNode.path)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-800"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? t("disk.copied") : t("disk.copyPath")}
                </button>
                <button
                  type="button"
                  onClick={() => handleExplain(selectedNode)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 py-1.5 font-medium text-zinc-100 hover:bg-white/[0.1]"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  {t("disk.canIDelete")}
                </button>
                {selectedNode.risk !== "critical" && (
                  <button
                    type="button"
                    onClick={() => handleMoveToTrash(selectedNode)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 font-medium text-amber-200 hover:bg-amber-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("disk.moveToTrash")}
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        !scanning && (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.1] bg-[#111115]/50 px-6 py-16 text-center">
            <HardDrive className="h-8 w-8 text-zinc-500" />
            <h3 className="mt-3 text-sm font-semibold text-zinc-200">{t("disk.emptyTitle")}</h3>
            <p className="mt-1 max-w-md text-xs text-zinc-500">{t("disk.emptyDesc")}</p>
          </div>
        )
      )}

      <ExplainDialog
        answer={explainAnswer}
        onClose={() => setExplainAnswer(null)}
        onOpenExplorer={(p) => api.openInExplorer(p)}
        onMoveToTrash={
          selectedNode && selectedNode.risk !== "critical"
            ? () => handleMoveToTrash(selectedNode)
            : undefined
        }
      />
    </div>
  );
}
