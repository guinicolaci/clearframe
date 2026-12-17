import { X, AlertTriangle, Trash2, FolderOpen } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import type { CleanupTargetItem } from "../types/clearframe";
import { formatBytes } from "../lib/format";
import { api } from "../lib/tauri";
import { RiskBadge } from "./RiskBadge";
import { CommandPreview } from "./CommandPreview";

interface DryRunModalProps {
  open: boolean;
  planId: string;
  items: CleanupTargetItem[];
  executing: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DryRunModal({
  open,
  planId,
  items,
  executing,
  onCancel,
  onConfirm,
}: DryRunModalProps) {
  const totalBytes = items.reduce((acc, i) => acc + i.sizeBytes, 0);
  const totalFiles = items.reduce((acc, i) => acc + i.fileCount, 0);
  const hasIrreversible = items.some((i) => !i.reversible);
  const hasTrash = items.some((i) => i.action === "move_to_trash");

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 6 }}
            className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-[#111115] shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Revisão antes de executar
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Plano <span className="font-mono text-zinc-300">{planId.slice(0, 8)}</span> ·
                  Nenhum arquivo foi alterado ainda.
                </p>
              </div>
              <button
                type="button"
                onClick={onCancel}
                disabled={executing}
                className="rounded-md p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
                  <div className="text-[11px] text-zinc-400">Espaço estimado</div>
                  <div className="mt-1 font-mono text-base font-semibold text-emerald-400 tabular-nums">
                    {formatBytes(totalBytes)}
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
                  <div className="text-[11px] text-zinc-400">Itens selecionados</div>
                  <div className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums">
                    {items.length} ({totalFiles.toLocaleString("pt-BR")} arq.)
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
                  <div className="text-[11px] text-zinc-400">Destino</div>
                  <div className="mt-1 text-xs text-zinc-200">
                    {hasTrash && "Itens em Atenção vão para a Lixeira. "}
                    {hasIrreversible
                      ? "Caches temporários são removidos direto."
                      : "Tudo recuperável na Lixeira."}
                  </div>
                </div>
              </div>

              {hasIrreversible && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-3 text-xs text-amber-200/90">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <span>
                    Caches temporários removidos permanentemente não passam pela Lixeira, mas o
                    Windows e os jogos recriam esses arquivos quando necessário. Arquivos em uso são
                    pulados.
                  </span>
                </div>
              )}

              <div className="space-y-2.5">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="space-y-2.5 rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-zinc-100">{item.name}</span>
                        <RiskBadge risk={item.risk} compact />
                      </div>
                      <span className="font-mono text-xs text-zinc-300 tabular-nums">
                        {formatBytes(item.sizeBytes)} · {item.fileCount.toLocaleString("pt-BR")} arq.
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400">{item.consequence}</p>
                    {item.warning && <p className="text-xs text-amber-300">{item.warning}</p>}

                    {item.matchedFiles.length > 0 && (
                      <div className="rounded-md border border-zinc-800/80 bg-zinc-950 p-2.5">
                        <div className="mb-1.5 text-[11px] font-medium text-zinc-400">
                          Arquivos encontrados ({item.matchedFiles.length}
                          {item.fileCount > item.matchedFiles.length
                            ? ` maiores de ${item.fileCount.toLocaleString("pt-BR")}`
                            : ""}
                          )
                        </div>
                        <div className="max-h-36 space-y-1 overflow-y-auto">
                          {item.matchedFiles.map((f) => (
                            <div
                              key={f.path}
                              className="flex items-center justify-between gap-2 rounded px-1.5 py-1 text-[11px] hover:bg-zinc-900"
                            >
                              <span className="truncate font-mono text-zinc-300" title={f.path}>
                                {f.name}
                              </span>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="font-mono text-zinc-400 tabular-nums">
                                  {formatBytes(f.sizeBytes)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => api.openInExplorer(f.path)}
                                  title="Mostrar no Explorer"
                                  className="text-zinc-500 hover:text-zinc-200"
                                >
                                  <FolderOpen className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <CommandPreview
                      command={item.commandPreview}
                      label={
                        item.action === "move_to_trash"
                          ? "Destino: Lixeira do Windows"
                          : "Caminhos exatos"
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/60 px-5 py-3.5">
              <span className="text-xs text-zinc-500">Registrado no log local de auditoria.</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={executing}
                  className="rounded-lg border border-zinc-700 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={onConfirm}
                  disabled={executing || items.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {executing ? "Executando..." : `Confirmar (${formatBytes(totalBytes)})`}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
