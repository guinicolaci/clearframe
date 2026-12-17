import { X, HelpCircle, FolderOpen, Trash2, ShieldAlert } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import type { CanIDeleteAnswer } from "../types/clearframe";
import { RiskBadge } from "./RiskBadge";

interface ExplainDialogProps {
  answer: CanIDeleteAnswer | null;
  onClose: () => void;
  onOpenExplorer?: (path: string) => void;
  onMoveToTrash?: (path: string) => void;
}

export function ExplainDialog({
  answer,
  onClose,
  onOpenExplorer,
  onMoveToTrash,
}: ExplainDialogProps) {
  return (
    <AnimatePresence>
      {answer && (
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
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <HelpCircle className="h-5 w-5 text-sky-400" />
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Posso apagar isso?
                  </h3>
                  <p className="mt-0.5 font-mono text-[11px] text-zinc-400 break-all">
                    {answer.path}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-zinc-100">{answer.name}</span>
                <RiskBadge risk={answer.risk} />
              </div>

              <div className="space-y-3">
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
                  <div className="font-semibold text-zinc-200">O que é</div>
                  <p className="mt-1 leading-relaxed text-zinc-400">{answer.whatIsIt}</p>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
                  <div className="font-semibold text-zinc-200">Avaliação de risco</div>
                  <p className="mt-1 leading-relaxed text-zinc-400">{answer.riskReason}</p>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
                  <div className="font-semibold text-zinc-200">O que acontece se apagar</div>
                  <p className="mt-1 leading-relaxed text-zinc-400">
                    {answer.whatHappensIfDeleted}
                  </p>
                </div>
              </div>

              {!answer.canDelete && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-rose-200">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
                  <span>
                    Protegido pela denylist do Clearframe. Exclusão bloqueada para proteger o
                    Windows, seus saves ou anti-cheats.
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/60 px-5 py-3.5">
              <div className="flex items-center gap-2">
                {onOpenExplorer && (
                  <button
                    type="button"
                    onClick={() => onOpenExplorer(answer.path)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    Abrir no Explorer
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {answer.canDelete && onMoveToTrash && (
                  <button
                    type="button"
                    onClick={() => onMoveToTrash(answer.path)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Enviar para Lixeira
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-zinc-800 px-3.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
                >
                  Fechar
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
