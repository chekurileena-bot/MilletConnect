import React from "react";
import { CheckCircle2, Clock, AlertCircle, ShieldCheck } from "lucide-react";
import type { VerificationStatus } from "@/types/auth";

type BadgeTone = "green" | "amber" | "gold" | "red" | "cream" | "neutral";

const toneClasses: Record<BadgeTone, string> = {
  green: "bg-millet-sage-soft text-millet-green-dark border-millet-green/20",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  gold: "bg-millet-accent-soft text-[#8C6114] border-millet-accent/35",
  red: "bg-red-50 text-red-700 border-red-200",
  cream: "bg-millet-cream-deep text-millet-ink border-millet-border",
  neutral: "bg-slate-100 text-slate-700 border-slate-200",
};

export function Badge({
  tone = "green",
  icon,
  children,
  className = "",
}: {
  tone?: BadgeTone;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneClasses[tone]} ${className}`}
    >
      {icon}
      {children}
    </span>
  );
}

export function VerificationBadge({ status }: { status?: VerificationStatus }) {
  if (!status || status === "PENDING") {
    return (
      <Badge tone="amber" icon={<Clock className="h-3.5 w-3.5" aria-hidden="true" />}>
        Verification Pending
      </Badge>
    );
  }
  if (status === "UNDER_REVIEW") {
    return (
      <Badge tone="amber" icon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}>
        Under Review
      </Badge>
    );
  }
  if (status === "VERIFIED") {
    return (
      <Badge tone="green" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>
        Verified
      </Badge>
    );
  }
  return (
    <Badge tone="red" icon={<AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />}>
      Verification Rejected
    </Badge>
  );
}
