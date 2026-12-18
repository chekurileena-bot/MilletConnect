"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  LayoutDashboard,
  ShieldCheck,
  ShoppingBag,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import type { OrderDisputeItem, OrderStatus } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

const ADMIN_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/admin", icon: LayoutDashboard },
  { label: "KYC Approvals", href: "/dashboard/admin/verifications", icon: ShieldCheck },
  { label: "Cert Audits", href: "/dashboard/admin/quality", icon: ClipboardCheck },
  { label: "Orders & Quotes", href: "/dashboard/admin/orders", icon: ShoppingBag },
  { label: "Disputes", href: "/dashboard/admin/disputes", icon: AlertTriangle, active: true },
  { label: "Analytics", icon: BarChart3, phaseTag: "Phase 8" },
];

export default function AdminDisputesPage() {
  const [disputes, setDisputes] = useState<OrderDisputeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [orderStatusMap, setOrderStatusMap] = useState<Record<string, OrderStatus | "">>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadDisputes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ disputes: OrderDisputeItem[] }>("/admin/disputes");
      setDisputes(res.data.disputes);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Failed to load disputes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDisputes();
  }, [loadDisputes]);

  async function handleResolve(disputeId: string) {
    setErr(null);
    setMsg(null);
    const resolutionNotes = (notesMap[disputeId] || "").trim();
    if (resolutionNotes.length < 5) {
      setErr("Enter clear resolution notes (at least 5 characters).");
      return;
    }

    setBusyId(disputeId);
    try {
      const targetOrderStatus = orderStatusMap[disputeId];
      await apiFetch(`/admin/disputes/${disputeId}/resolve`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "RESOLVED",
          resolutionNotes,
          ...(targetOrderStatus ? { orderStatus: targetOrderStatus } : {}),
        }),
      });
      setMsg("Dispute resolved and audit log recorded.");
      await loadDisputes();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to resolve dispute.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleGuard allowedRole="ADMIN">
      <DashboardShell
        title="Order Dispute Management"
        subtitle="Review escalated bulk order disputes and record resolution decisions"
        navItems={ADMIN_NAV}
        verificationStatus="VERIFIED"
      >
        <div className="space-y-5">
          {err && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{err}</span>
            </div>
          )}
          {msg && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-millet-green/30 bg-millet-sage-soft p-3.5 text-sm font-medium text-millet-green"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{msg}</span>
            </div>
          )}

          {loading && <LoadingState message="Loading order disputes..." />}
          {!loading && error && <ErrorState message={error} onRetry={loadDisputes} />}
          {!loading && !error && (
            <Card>
              <CardHeader title={`Escalated Disputes (${disputes.length})`} />
              <CardContent>
                {disputes.length === 0 ? (
                  <EmptyState
                    icon={<AlertTriangle className="h-6 w-6" aria-hidden="true" />}
                    title="No active disputes"
                    description="Order disputes raised by buyers or farmers appear here for resolution."
                  />
                ) : (
                  <div className="space-y-4">
                    {disputes.map((d) => (
                      <div
                        key={d.id}
                        className="space-y-3 rounded-xl border border-millet-border bg-white p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-millet-green">
                              {d.order?.orderNumber}
                            </span>
                            <Badge
                              tone={
                                d.status === "RESOLVED" || d.status === "CLOSED" ? "green" : "red"
                              }
                            >
                              {d.status}
                            </Badge>
                          </div>
                          <span className="text-millet-muted">{formatISTDate(d.createdAt)}</span>
                        </div>

                        <p className="text-sm font-semibold text-millet-ink">{d.reason}</p>
                        <p className="text-millet-muted">{d.description}</p>
                        <p className="text-millet-muted">
                          Raised by: {d.raisedBy.fullName} ({d.raisedBy.role}) • Order Value:{" "}
                          {d.order ? formatINR(Number(d.order.totalAmountInr)) : "—"}
                        </p>

                        {d.status === "OPEN" || d.status === "UNDER_REVIEW" ? (
                          <div className="flex flex-wrap items-center gap-2 border-t border-millet-border pt-3">
                            <input
                              type="text"
                              placeholder="Resolution notes..."
                              value={notesMap[d.id] || ""}
                              onChange={(e) =>
                                setNotesMap((prev) => ({ ...prev, [d.id]: e.target.value }))
                              }
                              className="min-w-[220px] flex-1 rounded-lg border border-millet-border px-3 py-1.5 text-xs"
                            />
                            <select
                              aria-label="Target order status after resolution"
                              value={orderStatusMap[d.id] || ""}
                              onChange={(e) =>
                                setOrderStatusMap((prev) => ({
                                  ...prev,
                                  [d.id]: e.target.value as OrderStatus | "",
                                }))
                              }
                              className="rounded-lg border border-millet-border bg-white px-2.5 py-1.5 text-xs"
                            >
                              <option value="">Keep Order Status</option>
                              <option value="CONFIRMED">Resume CONFIRMED</option>
                              <option value="PROCESSING">Resume PROCESSING</option>
                              <option value="DELIVERED">Mark DELIVERED</option>
                            </select>
                            <Button
                              size="sm"
                              isLoading={busyId === d.id}
                              onClick={() => handleResolve(d.id)}
                            >
                              Resolve Dispute
                            </Button>
                          </div>
                        ) : (
                          d.resolutionNotes && (
                            <p className="font-medium text-millet-green">
                              Resolution: {d.resolutionNotes}
                            </p>
                          )
                        )}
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
