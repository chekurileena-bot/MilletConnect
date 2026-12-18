import React from "react";
import { formatINR, formatISTDate } from "@/lib/formatters";
import type { NegotiationOfferItem, WeightUnit } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";

export function OfferHistoryTimeline({
  offers,
  weightUnit,
}: {
  offers: NegotiationOfferItem[];
  weightUnit: WeightUnit;
}) {
  if (!offers.length) {
    return <p className="text-xs text-millet-muted">No offers recorded yet.</p>;
  }

  return (
    <ol className="space-y-3">
      {offers.map((offer) => (
        <li key={offer.id} className="border-l-2 border-millet-green/30 pl-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  offer.action === "ACCEPT_OFFER"
                    ? "green"
                    : offer.action === "REJECT_OFFER" ||
                        offer.action === "WITHDRAW_OFFER" ||
                        offer.action === "EXPIRE_OFFER"
                      ? "red"
                      : "amber"
                }
              >
                {offer.action.replace(/_/g, " ")}
              </Badge>
              <span className="font-semibold text-millet-ink">
                {offer.sender.fullName} ({offer.sender.role})
              </span>
            </div>
            <span className="text-[11px] text-millet-muted">{formatISTDate(offer.createdAt)}</span>
          </div>
          <p className="mt-1 tabular-nums text-millet-ink">
            Price: <strong>{formatINR(Number(offer.offeredPricePerUnitInr))}</strong>/{weightUnit} •
            Qty: <strong>{offer.offeredQuantity}</strong> {weightUnit} ({offer.offeredQtyKg} kg)
          </p>
          {offer.notes && <p className="mt-0.5 text-millet-muted">{offer.notes}</p>}
        </li>
      ))}
    </ol>
  );
}
