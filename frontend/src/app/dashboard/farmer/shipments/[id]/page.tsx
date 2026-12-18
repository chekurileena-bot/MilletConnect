"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { getFarmerNav } from "@/lib/role-nav";
import type { ShipmentRecord } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { ShipmentDocumentViewer } from "@/components/logistics/ShipmentDocumentViewer";
import { ShipmentExceptionPanel } from "@/components/logistics/ShipmentExceptionPanel";
import { ShipmentStatusTracker } from "@/components/logistics/ShipmentStatusTracker";
import { ShipmentSummaryPanel } from "@/components/logistics/ShipmentSummaryPanel";
import { ShipmentTimeline } from "@/components/logistics/ShipmentTimeline";
import { Button } from "@/components/ui/Button";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function FarmerShipmentDetailPage() {
  const params = useParams<{ id: string }>();
  const shipmentId = params?.id ?? "";
  const [shipment, setShipment] = useState<ShipmentRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadShipment = useCallback(async () => {
    if (!shipmentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ shipment: ShipmentRecord }>(`/shipments/${shipmentId}`);
      setShipment(res.data.shipment);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load shipment details.");
    } finally {
      setLoading(false);
    }
  }, [shipmentId]);

  useEffect(() => {
    loadShipment();
  }, [loadShipment]);

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title="Shipment Tracking Details"
        subtitle="Track carrier pickup, transit hubs, proofs, and delivery confirmation"
        navItems={getFarmerNav("/dashboard/farmer/shipments")}
      >
        <div className="mb-4">
          <Link href="/dashboard/farmer/shipments">
            <Button size="sm" variant="ghost">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Shipments
            </Button>
          </Link>
        </div>

        {loading && <LoadingState message="Loading shipment tracking timeline..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadShipment} />}
        {!loading && !error && shipment && (
          <div className="space-y-6">
            <ShipmentSummaryPanel shipment={shipment} perspective="FARMER" />
            <ShipmentStatusTracker
              status={shipment.status}
              statusHistory={shipment.statusHistory}
              isDelayed={shipment.isDelayed}
              delayReason={shipment.delayReason}
              failureReason={shipment.failureReason}
            />
            <ShipmentTimeline
              statusHistory={shipment.statusHistory}
              trackingEvents={shipment.trackingEvents}
            />
            <ShipmentDocumentViewer
              shipmentId={shipment.id}
              documents={shipment.documents}
              deliveryProofs={shipment.deliveryProofs}
            />
            <ShipmentExceptionPanel
              shipment={shipment}
              role="FARMER"
              onReload={loadShipment}
            />
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
