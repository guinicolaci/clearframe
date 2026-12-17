import { ShieldCheck, AlertTriangle, ShieldAlert } from "lucide-react";
import type { RiskLevel } from "../types/clearframe";

interface RiskBadgeProps {
  risk: RiskLevel;
  compact?: boolean;
}

const STYLES: Record<
  RiskLevel,
  { label: string; classes: string; Icon: typeof ShieldCheck }
> = {
  safe: {
    label: "Seguro",
    classes: "bg-emerald-500/10 text-emerald-300 border-emerald-500/25",
    Icon: ShieldCheck,
  },
  caution: {
    label: "Atenção",
    classes: "bg-amber-500/10 text-amber-300 border-amber-500/25",
    Icon: AlertTriangle,
  },
  critical: {
    label: "Crítico / Protegido",
    classes: "bg-rose-500/10 text-rose-300 border-rose-500/25",
    Icon: ShieldAlert,
  },
};

export function RiskBadge({ risk, compact = false }: RiskBadgeProps) {
  const { label, classes, Icon } = STYLES[risk];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${classes} ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-xs"
      }`}
    >
      <Icon className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
      <span>{label}</span>
    </span>
  );
}
