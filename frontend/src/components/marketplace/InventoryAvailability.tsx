import React from "react";
import { Boxes } from "lucide-react";
import { formatWeightFromKg } from "@/lib/formatters";

export function InventoryAvailability({
  availableQtyKg,
  minOrderQtyKg,
}: {
  availableQtyKg: number;
  minOrderQtyKg?: number | null;
}) {
  const inStock = availableQtyKg > 0;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span
        className={`inline-flex items-center gap-1.5 font-semibold ${
          inStock ? "text-millet-green" : "text-amber-700"
        }`}
      >
        <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
        {inStock
          ? `Available: ${formatWeightFromKg(availableQtyKg, "QUINTAL")} (${formatWeightFromKg(
              availableQtyKg,
              "KG"
            )})`
          : "Batch Stock Allocation Pending"}
      </span>
      {minOrderQtyKg ? (
        <span className="rounded bg-millet-cream-deep px-2 py-0.5 text-[11px] text-millet-muted">
          MOQ: {formatWeightFromKg(minOrderQtyKg, "KG")}
        </span>
      ) : null}
    </div>
  );
}
