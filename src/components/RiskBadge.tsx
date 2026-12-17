import type { RiskLevel } from "../types/clearframe";

interface RiskBadgeProps {
  risk: RiskLevel;
  compact?: boolean;
}

const STYLES: Record<RiskLevel, { label: string; dot: string; classes: string }> = {
  safe: {
    label: "Seguro",
    dot: "bg-emerald-400",
    classes: "bg-emerald-500/[0.08] text-emerald-300 border-emerald-500/20",
  },
  caution: {
    label: "Atenção",
    dot: "bg-amber-400",
    classes: "bg-amber-500/[0.08] text-amber-300 border-amber-500/20",
  },
  critical: {
    label: "Protegido",
    dot: "bg-rose-400",
    classes: "bg-rose-500/[0.08] text-rose-300 border-rose-500/20",
  },
};

export function RiskBadge({ risk, compact = false }: RiskBadgeProps) {
  const { label, dot, classes } = STYLES[risk];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-medium ${classes} ${
        compact ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-0.5 text-xs"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      <span>{label}</span>
    </span>
  );
}
