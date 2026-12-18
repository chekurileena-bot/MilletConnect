"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Boxes,
  CheckCircle2,
  ExternalLink,
  FileText,
  Handshake,
  IndianRupee,
  LayoutDashboard,
  ShieldCheck,
  ShoppingBag,
  Sprout,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import type { PurchaseOrderRecord } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

const FARMER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/farmer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/farmer/onboarding", icon: ShieldCheck },
  { label: "Crop Listings", href: "/dashboard/farmer/crops", icon: Sprout },
  { label: "Inventory Batches", href: "/dashboard/farmer/batches", icon: Boxes },
  { label: "Incoming Requests", href: "/dashboard/farmer/requests", icon: FileText },
  { label: "Negotiations", href: "/dashboard/farmer/negotiations", icon: Handshake },
  { label: "Bulk Orders", href: "/dashboard/farmer/orders", icon: ShoppingBag, active: true },
];

export default function FarmerOrdersPage() {
  const [orders, setOrders] = useState<PurchaseOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ orders: PurchaseOrderRecord[] }>("/orders");
      setOrders(res.data.orders);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load bulk orders.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const completedRevenue = orders
    .filter((o) => o.status === "DELIVERED")
    .reduce((sum, o) => sum + Number(o.totalAmountInr), 0);
  const activeOrders = orders.filter(
    (o) => o.status !== "CANCELLED" && o.status !== "DELIVERED"
  ).length;

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title="Incoming Bulk Orders & Fulfillment"
        subtitle="Confirm orders, prepare millet dispatches, and monitor completed sales revenue"
        navItems={FARMER_NAV}
      >
        {loading && <LoadingState message="Loading incoming bulk orders..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadOrders} />}
        {!loading && !error && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard
                label="Total Bulk Orders"
                value={orders.length}
                hint="From accepted quotations"
                icon={ShoppingBag}
              />
              <StatCard
                label="Active Fulfillment"
                value={activeOrders}
                hint="Pending / Processing / Transit"
                icon={CheckCircle2}
              />
              <StatCard
                label="Completed Sales Revenue"
                value={formatINR(completedRevenue)}
                hint="Delivered orders (INR)"
                icon={IndianRupee}
              />
            </div>

            <Card>
              <CardHeader title={`Bulk Orders (${orders.length})`} />
              <CardContent>
                {orders.length === 0 ? (
                  <EmptyState
                    icon={<ShoppingBag className="h-6 w-6" aria-hidden="true" />}
                    title="No incoming bulk orders yet"
                    description="Once you accept a buyer quotation and the buyer confirms an order, it appears here."
                  />
                ) : (
                  <div className="space-y-3">
                    {orders.map((order) => (
                      <div
                        key={order.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-millet-border bg-white p-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-millet-green">
                              {order.orderNumber}
                            </span>
                            <Badge
                              tone={
                                order.status === "DELIVERED"
                                  ? "green"
                                  : order.status === "CANCELLED" || order.status === "DISPUTED"
                                    ? "red"
                                    : "amber"
                              }
                            >
                              {order.status.replace(/_/g, " ")}
                            </Badge>
                          </div>
                          <p className="text-xs font-semibold text-millet-ink">
                            Buyer: {order.buyerProfile.organizationName} • {order.items[0]?.milletType}{" "}
                            ({order.items[0]?.quantity} {order.items[0]?.weightUnit})
                          </p>
                          <p className="text-xs text-millet-muted">
                            Amount: <strong>{formatINR(Number(order.totalAmountInr))}</strong> • Deliver
                            to {order.deliveryCity}, {order.deliveryState} by{" "}
                            {formatISTDate(order.expectedDeliveryDate)}
                          </p>
                        </div>

                        <Link href={`/dashboard/farmer/orders/${order.id}`}>
                          <Button size="sm">
                            Process Order
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
