import { Terminal, Copy, Check } from "lucide-react";
import { useState } from "react";

interface CommandPreviewProps {
  command: string;
  label?: string;
}

export function CommandPreview({
  command,
  label = "Comando / ação exata",
}: CommandPreviewProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may not be available in headless contexts
    }
  };

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950/90 p-3">
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-400">
        <span className="inline-flex items-center gap-1.5 font-medium uppercase tracking-wider">
          <Terminal className="h-3.5 w-3.5 text-zinc-500" />
          {label}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-400">Copiado</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copiar</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs text-zinc-200">
        {command}
      </pre>
    </div>
  );
}
