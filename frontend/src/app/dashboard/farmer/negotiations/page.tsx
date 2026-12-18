"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Boxes,
  FileText,
  Handshake,
  LayoutDashboard,
  ShieldCheck,
  ShoppingBag,
  Sprout,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import type { QuotationRequestItem } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { NegotiationPanel } from "@/components/commerce/NegotiationPanel";

const FARMER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/farmer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/farmer/onboarding", icon: ShieldCheck },
  { label: "Crop Listings", href: "/dashboard/farmer/crops", icon: Sprout },
  { label: "Inventory Batches", href: "/dashboard/farmer/batches", icon: Boxes },
  { label: "Incoming Requests", href: "/dashboard/farmer/requests", icon: FileText },
  { label: "Negotiations", href: "/dashboard/farmer/negotiations", icon: Handshake, active: true },
  { label: "Bulk Orders", href: "/dashboard/farmer/orders", icon: ShoppingBag },
];

export default function FarmerNegotiationsPage() {
  const [negotiations, setNegotiations] = useState<QuotationRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadNegotiations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ negotiations: QuotationRequestItem[] }>("/negotiations");
      setNegotiations(res.data.negotiations);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load negotiations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNegotiations();
  }, [loadNegotiations]);

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title="Farmer Price Negotiations"
        subtitle="Accept, decline, or counter buyer offers and extend quotation validity"
        navItems={FARMER_NAV}
      >
        {loading && <LoadingState message="Loading price negotiations..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadNegotiations} />}
        {!loading && !error && negotiations.length === 0 && (
          <EmptyState
            icon={<Handshake className="h-6 w-6" aria-hidden="true" />}
            title="No active negotiations"
            description="When buyers submit quotation requests on your active listings, you can negotiate terms here."
            action={
              <Link href="/dashboard/farmer/crops">
                <Button size="sm">Manage Crop Listings</Button>
              </Link>
            }
          />
        )}
        {!loading && !error && negotiations.length > 0 && (
          <div className="space-y-5">
            {negotiations.map((neg) => (
              <NegotiationPanel key={neg.id} negotiation={neg} onUpdated={loadNegotiations} />
            ))}
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
