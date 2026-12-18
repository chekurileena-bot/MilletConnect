import React from "react";
import { formatINR } from "@/lib/formatters";

export function PriceDisplay({
  perKg,
  perQuintal,
  perTonne,
  compact = false,
}: {
  perKg: number;
  perQuintal: number;
  perTonne: number;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <div className="tabular-nums">
        <span className="text-lg font-bold text-millet-ink">{formatINR(perQuintal)}</span>
        <span className="text-xs text-millet-muted"> / quintal</span>
        <span className="block text-[11px] text-millet-muted">
          {formatINR(perKg)}/kg • {formatINR(perTonne)}/tonne
        </span>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-3 gap-2 rounded-xl border border-millet-border bg-millet-cream/60 p-3 text-center tabular-nums">
      <div>
        <span className="block text-[11px] font-medium text-millet-muted">Per kg</span>
        <strong className="text-sm font-bold text-millet-ink">{formatINR(perKg)}</strong>
      </div>
      <div className="border-x border-millet-border px-2">
        <span className="block text-[11px] font-medium text-millet-muted">Per quintal</span>
        <strong className="text-sm font-bold text-millet-green">{formatINR(perQuintal)}</strong>
      </div>
      <div>
        <span className="block text-[11px] font-medium text-millet-muted">Per tonne</span>
        <strong className="text-sm font-bold text-millet-ink">{formatINR(perTonne)}</strong>
      </div>
    </div>
  );
}
