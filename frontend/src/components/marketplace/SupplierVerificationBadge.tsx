import React from "react";
import { BadgeCheck, ShieldAlert } from "lucide-react";
import type { VerificationStatus } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";

export function SupplierVerificationBadge({
  status,
  isFpo = false,
}: {
  status: VerificationStatus;
  isFpo?: boolean;
}) {
  if (status === "VERIFIED") {
    return (
      <Badge tone="green" icon={<BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />}>
        {isFpo ? "Verified FPO" : "Verified Farmer"}
      </Badge>
    );
  }
  return (
    <Badge tone="neutral" icon={<ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}>
      Unverified
    </Badge>
  );
}
