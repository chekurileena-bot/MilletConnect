"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  ClipboardCheck,
  IndianRupee,
  LayoutDashboard,
  ShieldCheck,
  ShoppingBag,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import type { PurchaseOrderRecord, QuotationRequestItem } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

const ADMIN_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/admin", icon: LayoutDashboard },
  { label: "KYC Approvals", href: "/dashboard/admin/verifications", icon: ShieldCheck },
  { label: "Cert Audits", href: "/dashboard/admin/quality", icon: ClipboardCheck },
  { label: "Orders & Quotes", href: "/dashboard/admin/orders", icon: ShoppingBag, active: true },
  { label: "Disputes", href: "/dashboard/admin/disputes", icon: AlertTriangle },
  { label: "Analytics", icon: BarChart3, phaseTag: "Phase 8" },
];

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<PurchaseOrderRecord[]>([]);
  const [requests, setRequests] = useState<QuotationRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ordRes, reqRes] = await Promise.all([
        apiFetch<{ orders: PurchaseOrderRecord[] }>("/orders"),
        apiFetch<{ requests: QuotationRequestItem[] }>("/quotations/requests"),
      ]);
      setOrders(ordRes.data.orders);
      setRequests(reqRes.data.requests);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load procurement data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const gmv = orders
    .filter((o) => o.status !== "CANCELLED")
    .reduce((sum, o) => sum + Number(o.totalAmountInr), 0);

  return (
    <RoleGuard allowedRole="ADMIN">
      <DashboardShell
        title="Platform Orders & Negotiations Monitor"
        subtitle="Audit quotation requests, active negotiations, and bulk order fulfillment"
        navItems={ADMIN_NAV}
        verificationStatus="VERIFIED"
      >
        {loading && <LoadingState message="Loading platform procurement overview..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadData} />}
        {!loading && !error && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard
                label="Total Quotation Requests"
                value={requests.length}
                hint="Read-only commercial audit"
                icon={ClipboardCheck}
              />
              <StatCard
                label="Total Bulk Orders"
                value={orders.length}
                hint={`${orders.filter((o) => o.status === "CANCELLED").length} cancelled`}
                icon={ShoppingBag}
              />
              <StatCard
                label="Active Procurement GMV"
                value={formatINR(gmv)}
                hint="Excludes cancelled orders"
                icon={IndianRupee}
              />
            </div>

            <Card>
              <CardHeader
                title={`Bulk Orders (${orders.length})`}
                description="Admins monitor fulfillment & disputes without altering agreed commercial terms."
              />
              <CardContent>
                {orders.length === 0 ? (
                  <EmptyState
                    icon={<ShoppingBag className="h-6 w-6" aria-hidden="true" />}
                    title="No bulk orders placed yet"
                    description="Orders converted from accepted quotations will appear here."
                  />
                ) : (
                  <div className="space-y-3">
                    {orders.map((order) => (
                      <div
                        key={order.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-millet-border bg-white p-4 text-xs"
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
                          <p className="text-millet-ink">
                            <strong>{order.buyerProfile.organizationName}</strong> ←{" "}
                            <strong>{order.farmerProfile.farmOrFpoName}</strong> •{" "}
                            {formatINR(Number(order.totalAmountInr))}
                          </p>
                          <p className="text-millet-muted">
                            Quotation: {order.quotation.quotationNumber} • Created{" "}
                            {formatISTDate(order.createdAt)}
                          </p>
                        </div>
                        <Badge tone="neutral">
                          Payment: {order.paymentRecord?.status || "NOT_INITIATED"}
                        </Badge>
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
