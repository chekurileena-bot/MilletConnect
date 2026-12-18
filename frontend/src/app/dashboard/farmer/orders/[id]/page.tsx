"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Boxes,
  CheckCircle2,
  FileText,
  Handshake,
  LayoutDashboard,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  Truck,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import type { OrderStatus, PurchaseOrderRecord } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { OrderStatusTracker } from "@/components/commerce/OrderStatusTracker";
import { OrderSummary } from "@/components/commerce/OrderSummary";
import { OrderTimeline } from "@/components/commerce/OrderTimeline";

const FARMER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/farmer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/farmer/onboarding", icon: ShieldCheck },
  { label: "Crop Listings", href: "/dashboard/farmer/crops", icon: Sprout },
  { label: "Inventory Batches", href: "/dashboard/farmer/batches", icon: Boxes },
  { label: "Incoming Requests", href: "/dashboard/farmer/requests", icon: FileText },
  { label: "Negotiations", href: "/dashboard/farmer/negotiations", icon: Handshake },
  { label: "Bulk Orders", href: "/dashboard/farmer/orders", icon: ShoppingBag, active: true },
];

const NEXT_STEP_MAP: Partial<Record<OrderStatus, { next: OrderStatus; label: string }>> = {
  PENDING_CONFIRMATION: { next: "CONFIRMED", label: "Confirm Order" },
  CONFIRMED: { next: "PROCESSING", label: "Start Processing & Packing" },
  PROCESSING: { next: "READY_FOR_DISPATCH", label: "Mark Ready for Dispatch" },
  READY_FOR_DISPATCH: { next: "DISPATCHED", label: "Mark Dispatched" },
  DISPATCHED: { next: "IN_TRANSIT", label: "Mark In Transit" },
  IN_TRANSIT: { next: "DELIVERED", label: "Mark Delivered & Complete Sale" },
};

export default function FarmerOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id;

  const [order, setOrder] = useState<PurchaseOrderRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadOrder = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ order: PurchaseOrderRecord }>(`/orders/${orderId}`);
      setOrder(res.data.order);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load order details.");
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  async function handleAdvance(nextStatus: OrderStatus) {
    if (!orderId) return;
    setActionErr(null);
    setActionMsg(null);
    setBusy(true);
    try {
      await apiFetch(`/orders/${orderId}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: nextStatus,
          remarks: remarks.trim() || `Order updated to ${nextStatus}`,
        }),
      });
      setRemarks("");
      setActionMsg(`Order status updated to ${nextStatus.replace(/_/g, " ")}.`);
      await loadOrder();
    } catch (e) {
      setActionErr(e instanceof ApiClientError ? e.message : "Failed to update order status.");
    } finally {
      setBusy(false);
    }
  }

  const nextAction = order ? NEXT_STEP_MAP[order.status] : undefined;

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title="Fulfill Bulk Order"
        subtitle="Confirm bulk order, prepare shipment batches, and log dispatch milestones"
        navItems={FARMER_NAV}
      >
        <div className="mb-4">
          <Link href="/dashboard/farmer/orders">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Bulk Orders
            </Button>
          </Link>
        </div>

        {loading && <LoadingState message="Loading bulk order details..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadOrder} />}
        {!loading && !error && order && (
          <div className="space-y-6">
            {actionErr && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{actionErr}</span>
              </div>
            )}
            {actionMsg && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-millet-green/30 bg-millet-sage-soft p-3.5 text-sm font-medium text-millet-green"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{actionMsg}</span>
              </div>
            )}

            <OrderStatusTracker status={order.status} />
            <OrderSummary order={order} />

            {nextAction && (
              <Card>
                <CardHeader
                  title="Update Fulfillment Status"
                  description="Delivering the order automatically moves reserved batch stock into sold stock."
                />
                <CardContent className="space-y-3">
                  <input
                    type="text"
                    placeholder="Optional dispatch / packing remarks..."
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    className="w-full rounded-lg border border-millet-border px-3 py-2 text-sm text-millet-ink"
                  />
                  <Button
                    size="sm"
                    isLoading={busy}
                    onClick={() => handleAdvance(nextAction.next)}
                  >
                    <Truck className="h-4 w-4" aria-hidden="true" />
                    {nextAction.label}
                  </Button>
                </CardContent>
              </Card>
            )}

            <OrderTimeline history={order.statusHistory} />
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
