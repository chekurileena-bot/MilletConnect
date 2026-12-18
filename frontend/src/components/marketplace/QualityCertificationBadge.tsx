import React from "react";
import { Award, ShieldCheck } from "lucide-react";
import { GRAIN_GRADE_LABELS } from "@/lib/constants";
import type { GrainGrade } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";

export function QualityCertificationBadge({
  isCertified,
  grade,
  organicVerified = false,
}: {
  isCertified: boolean;
  grade: GrainGrade | null;
  organicVerified?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {isCertified && grade ? (
        <Badge tone="green" icon={<Award className="h-3.5 w-3.5" aria-hidden="true" />}>
          Lab Certified • {GRAIN_GRADE_LABELS[grade]}
        </Badge>
      ) : (
        <Badge tone="cream">Lab Cert Pending</Badge>
      )}
      {organicVerified && (
        <Badge tone="green" icon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}>
          Organic Verified
        </Badge>
      )}
    </div>
  );
}
