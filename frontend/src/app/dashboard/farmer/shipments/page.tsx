"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, PackageCheck, Plus, Search, Truck } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { getFarmerNav } from "@/lib/role-nav";
import type { PurchaseOrderRecord, ShipmentRecord } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { ShipmentCard } from "@/components/logistics/ShipmentCard";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

const ELIGIBLE_ORDER_STATUSES = ["CONFIRMED", "PROCESSING", "READY_FOR_DISPATCH"];

export default function FarmerShipmentsPage() {
  const [shipments, setShipments] = useState<ShipmentRecord[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderRecord[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [delayedOnly, setDelayedOnly] = useState(false);

  // Create shipment collapsible panel
  const [showCreate, setShowCreate] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [shipQty, setShipQty] = useState("");
  const [notes, setNotes] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [shipRes, ordRes] = await Promise.all([
        apiFetch<{ shipments: ShipmentRecord[] }>("/shipments"),
        apiFetch<{ orders: PurchaseOrderRecord[] }>("/orders"),
      ]);
      setShipments(shipRes.data.shipments);
      setOrders(
        ordRes.data.orders.filter((o) => ELIGIBLE_ORDER_STATUSES.includes(o.status))
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load shipments.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedOrder = orders.find((o) => o.id === selectedOrderId) ?? null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shipments.filter((s) => {
      if (statusFilter && s.status !== statusFilter) return false;
      if (
        delayedOnly &&
        (!s.isDelayed || ["DELIVERED", "CANCELLED", "RETURNED"].includes(s.status))
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.shipmentNumber.toLowerCase().includes(q) ||
        s.order.orderNumber.toLowerCase().includes(q) ||
        s.destinationLabel.toLowerCase().includes(q) ||
        s.destinationCity.toLowerCase().includes(q) ||
        s.items.some((i) => i.varietyName.toLowerCase().includes(q))
      );
    });
  }, [shipments, search, statusFilter, delayedOnly]);

  async function handleCreateShipment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrder || selectedOrder.items.length === 0) return;
    setCreateError(null);
    setCreateSuccess(null);
    setCreating(true);
    try {
      const item = selectedOrder.items[0];
      const quantity = shipQty ? Number(shipQty) : Number(item.quantity);
      const res = await apiFetch<{ shipment: ShipmentRecord }>("/shipments", {
        method: "POST",
        body: JSON.stringify({
          orderId: selectedOrder.id,
          idempotencyKey: `ui-farmer-${selectedOrder.id}-${Date.now()}`,
          items: [
            {
              orderItemId: item.id,
              quantity,
              weightUnit: item.weightUnit,
            },
          ],
          notes: notes.trim() || undefined,
        }),
      });
      setCreateSuccess(`Shipment ${res.data.shipment.shipmentNumber} initiated.`);
      setShowCreate(false);
      setSelectedOrderId("");
      setShipQty("");
      setNotes("");
      await loadData();
    } catch (err) {
      setCreateError(err instanceof ApiClientError ? err.message : "Failed to create shipment.");
    } finally {
      setCreating(false);
    }
  }

  const inTransitCount = shipments.filter((s) =>
    ["PICKED_UP", "AT_ORIGIN_WAREHOUSE", "IN_TRANSIT", "AT_DESTINATION_WAREHOUSE", "OUT_FOR_DELIVERY"].includes(
      s.status
    )
  ).length;
  const deliveredCount = shipments.filter((s) => s.status === "DELIVERED").length;
  const delayedCount = shipments.filter(
    (s) => s.isDelayed && !["DELIVERED", "CANCELLED", "RETURNED"].includes(s.status)
  ).length;

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title="Farmer Shipments & Dispatch Tracking"
        subtitle="Track pickups, carrier assignments, proofs, and delivery progress for your bulk orders"
        navItems={getFarmerNav("/dashboard/farmer/shipments")}
      >
        {loading && <LoadingState message="Loading farmer shipments..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadData} />}
        {!loading && !error && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Total Shipments" value={shipments.length} icon={Truck} />
              <StatCard label="Active In Transit" value={inTransitCount} icon={PackageCheck} />
              <StatCard label="Delivered" value={deliveredCount} icon={CheckCircle2} />
              <StatCard label="Delayed Alerts" value={delayedCount} icon={AlertTriangle} />
            </div>

            {createSuccess && (
              <div className="rounded-lg border border-millet-green/30 bg-millet-sage-soft/60 p-3 text-xs font-semibold text-millet-green">
                {createSuccess}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-1 flex-wrap items-center gap-3">
                <div className="relative min-w-[220px] flex-1 max-w-sm">
                  <Search
                    className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-millet-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search shipment #, order #, buyer, crop..."
                    aria-label="Search shipments"
                    className="w-full rounded-lg border border-millet-border bg-white py-2 pl-9 pr-3 text-sm text-millet-ink"
                  />
                </div>
                <select
                  aria-label="Filter shipments by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
                >
                  <option value="">All Statuses</option>
                  <option value="CREATED">Created</option>
                  <option value="PARTNER_ASSIGNED">Partner Assigned</option>
                  <option value="PICKUP_SCHEDULED">Pickup Scheduled</option>
                  <option value="PICKED_UP">Picked Up</option>
                  <option value="IN_TRANSIT">In Transit</option>
                  <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
                  <option value="DELIVERED">Delivered</option>
                  <option value="DELIVERY_FAILED">Delivery Failed</option>
                  <option value="RETURN_INITIATED">Return Initiated</option>
                  <option value="RETURNED">Returned</option>
                </select>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-millet-ink">
                  <input
                    type="checkbox"
                    checked={delayedOnly}
                    onChange={(e) => setDelayedOnly(e.target.checked)}
                    className="rounded border-millet-border"
                  />
                  Delayed Only
                </label>
              </div>

              {orders.length > 0 && (
                <Button size="sm" onClick={() => setShowCreate((prev) => !prev)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {showCreate ? "Close Form" : "Initiate Shipment"}
                </Button>
              )}
            </div>

            {showCreate && (
              <Card>
                <CardHeader
                  title="Initiate Shipment from Confirmed Order"
                  description="Create a shipment record ready for Admin logistics carrier assignment"
                />
                <CardContent>
                  <form onSubmit={handleCreateShipment} className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Select
                        label="Eligible Purchase Order"
                        value={selectedOrderId}
                        onChange={(e) => {
                          setSelectedOrderId(e.target.value);
                          const ord = orders.find((o) => o.id === e.target.value);
                          setShipQty(ord?.items[0]?.quantity ?? "");
                        }}
                        required
                      >
                        <option value="">Select an eligible order...</option>
                        {orders.map((ord) => (
                          <option key={ord.id} value={ord.id}>
                            {ord.orderNumber} — {ord.buyerProfile.organizationName} (
                            {ord.items[0]?.quantity} {ord.items[0]?.weightUnit})
                          </option>
                        ))}
                      </Select>
                      <Input
                        label={`Quantity (${selectedOrder?.items[0]?.weightUnit ?? "QUINTAL"})`}
                        type="number"
                        step="0.001"
                        value={shipQty}
                        onChange={(e) => setShipQty(e.target.value)}
                        required
                      />
                    </div>
                    <Input
                      label="Dispatch Instructions"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional loading bay & sack count notes"
                    />
                    {createError && <p className="text-xs font-medium text-red-700">{createError}</p>}
                    <Button type="submit" size="sm" disabled={creating}>
                      {creating ? "Creating..." : "Create Shipment"}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            )}

            {filtered.length === 0 ? (
              <EmptyState
                icon={<Truck className="h-6 w-6" aria-hidden="true" />}
                title="No matching shipments"
                description="Shipments linked to your confirmed bulk orders appear here."
              />
            ) : (
              <div className="space-y-3">
                {filtered.map((sh) => (
                  <ShipmentCard
                    key={sh.id}
                    shipment={sh}
                    href={`/dashboard/farmer/shipments/${sh.id}`}
                    perspective="FARMER"
                    actionLabel="View Timeline"
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
