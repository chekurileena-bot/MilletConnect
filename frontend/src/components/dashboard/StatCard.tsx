import React from "react";
import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/Card";

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  accent = false,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  accent?: boolean;
}) {
  return (
    <Card className="hover:border-millet-green/35 hover:shadow-md">
      <CardContent className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wide text-millet-muted">{label}</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-millet-ink">{value}</p>
          {hint && <p className="mt-1 break-words text-xs font-medium text-millet-green">{hint}</p>}
        </div>
        <div
          className={`shrink-0 rounded-xl p-2.5 ${
            accent
              ? "bg-millet-accent-soft text-[#8C6114]"
              : "bg-millet-sage-soft text-millet-green-dark"
          }`}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
      </CardContent>
    </Card>
  );
}
