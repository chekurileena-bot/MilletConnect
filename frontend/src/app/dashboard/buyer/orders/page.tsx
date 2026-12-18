"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CreditCard,
  ExternalLink,
  ShoppingBag,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import { getBuyerNav } from "@/lib/role-nav";
import type { PurchaseOrderRecord } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function BuyerOrdersPage() {
  const [orders, setOrders] = useState<PurchaseOrderRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?status=${statusFilter}` : "";
      const res = await apiFetch<{ orders: PurchaseOrderRecord[] }>(`/orders${qs}`);
      setOrders(res.data.orders);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load bulk orders.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Bulk Orders & Purchase History"
        subtitle="Track active millet procurements, delivery milestones, and cancelled orders"
        navItems={getBuyerNav("/dashboard/buyer/orders")}
      >
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              aria-label="Filter orders by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
            >
              <option value="">All Order Statuses</option>
              <option value="PENDING_CONFIRMATION">Pending Confirmation</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="PROCESSING">Processing</option>
              <option value="READY_FOR_DISPATCH">Ready for Dispatch</option>
              <option value="DISPATCHED">Dispatched</option>
              <option value="IN_TRANSIT">In Transit</option>
              <option value="DELIVERED">Delivered</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="DISPUTED">Disputed</option>
            </select>
            <Link href="/dashboard/buyer/quotations">
              <Button size="sm" variant="secondary">
                Place Order from Accepted Quotation
              </Button>
            </Link>
          </div>

          {loading && <LoadingState message="Loading bulk orders..." />}
          {!loading && error && <ErrorState message={error} onRetry={loadOrders} />}
          {!loading && !error && (
            <Card>
              <CardHeader title={`Orders (${orders.length})`} />
              <CardContent>
                {orders.length === 0 ? (
                  <EmptyState
                    icon={<ShoppingBag className="h-6 w-6" aria-hidden="true" />}
                    title="No bulk orders found"
                    description="Accept a quotation in Negotiations and click Place Bulk Order to reserve batch stock."
                    action={
                      <Link href="/dashboard/buyer/quotations">
                        <Button size="sm">View Quotations</Button>
                      </Link>
                    }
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
                            {order.farmerProfile.farmOrFpoName} •{" "}
                            {order.items[0]?.milletType} ({order.items[0]?.quantity}{" "}
                            {order.items[0]?.weightUnit})
                          </p>
                          <p className="text-xs text-millet-muted">
                            Total: <strong>{formatINR(Number(order.totalAmountInr))}</strong> •
                            Expected: {formatISTDate(order.expectedDeliveryDate)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {order.paymentRecord?.status !== "PAID" &&
                            order.status !== "PENDING_CONFIRMATION" &&
                            order.status !== "CANCELLED" &&
                            order.status !== "DISPUTED" && (
                              <Link href={`/dashboard/buyer/orders/${order.id}/checkout`}>
                                <Button size="sm" variant="secondary">
                                  <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                                  Pay Now
                                </Button>
                              </Link>
                            )}
                          <Link href={`/dashboard/buyer/orders/${order.id}`}>
                            <Button size="sm">
                              Track Order
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </DashboardShell>
    </RoleGuard>
  );
}
