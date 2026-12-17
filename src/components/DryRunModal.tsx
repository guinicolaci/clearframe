import { X, ShieldCheck, AlertTriangle, Trash2 } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import type { CleanupTargetItem } from "../types/clearframe";
import { formatBytes } from "../lib/format";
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-zinc-800 px-6 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-emerald-400" />
                  <h2 className="text-base font-semibold text-zinc-100">
                    Revisão Dry-Run antes de executar
                  </h2>
                </div>
                <p className="mt-1 text-xs text-zinc-400">
                  Plano validado pelo backend Rust (<span className="font-mono">{planId.slice(0, 8)}</span>). Nenhum arquivo foi alterado ainda.
                </p>
              </div>
              <button
                type="button"
                onClick={onCancel}
                disabled={executing}
                className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                  <div className="text-xs text-zinc-400">Espaço estimado</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-emerald-400 tabular-nums">
                    {formatBytes(totalBytes)}
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                  <div className="text-xs text-zinc-400">Itens selecionados</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-zinc-100 tabular-nums">
                    {items.length} ({totalFiles.toLocaleString("pt-BR")} arq.)
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                  <div className="text-xs text-zinc-400">Reversibilidade</div>
                  <div className="mt-1 text-xs font-medium text-zinc-200">
                    {hasTrash && "Itens 🟡 vão para a Lixeira. "}
                    {hasIrreversible
                      ? "Caches 🟢 são removidos (regenerados pelo sistema)."
                      : "Totalmente recuperável na Lixeira."}
                  </div>
                </div>
              </div>

              {hasIrreversible && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div>
                    <span className="font-semibold">Atenção à reversibilidade:</span> arquivos
                    temporários e caches removidos permanentemente não vão para a Lixeira, mas o
                    Windows e os jogos recriam esses caches automaticamente quando necessário.
                    Arquivos em uso serão pulados com segurança.
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/50 p-3.5"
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
                    {item.warning && (
                      <p className="text-xs text-amber-300">{item.warning}</p>
                    )}
                    <CommandPreview
                      command={item.commandPreview}
                      label={
                        item.action === "move_to_trash"
                          ? "Destino: Lixeira do Windows"
                          : "Ação / caminhos exatos"
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/60 px-6 py-4">
              <span className="text-xs text-zinc-400">
                Tudo será registrado no log local de auditoria.
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={executing}
                  className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={onConfirm}
                  disabled={executing || items.length === 0}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {executing ? "Executando..." : `Confirmar e liberar ${formatBytes(totalBytes)}`}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
