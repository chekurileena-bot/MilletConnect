"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { getLogisticsNav } from "@/lib/role-nav";
import type { ShipmentRecord } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { DeliveryProofUpload } from "@/components/logistics/DeliveryProofUpload";
import { PickupConfirmationForm } from "@/components/logistics/PickupConfirmationForm";
import { ShipmentDocumentViewer } from "@/components/logistics/ShipmentDocumentViewer";
import { ShipmentExceptionPanel } from "@/components/logistics/ShipmentExceptionPanel";
import { ShipmentStatusTracker } from "@/components/logistics/ShipmentStatusTracker";
import { ShipmentSummaryPanel } from "@/components/logistics/ShipmentSummaryPanel";
import { ShipmentTimeline } from "@/components/logistics/ShipmentTimeline";
import { TrackingEventForm } from "@/components/logistics/TrackingEventForm";
import { Button } from "@/components/ui/Button";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function LogisticsShipmentDetailPage() {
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
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load shipment details or assignment."
      );
    } finally {
      setLoading(false);
    }
  }, [shipmentId]);

  useEffect(() => {
    loadShipment();
  }, [loadShipment]);

  return (
    <RoleGuard allowedRole="LOGISTICS_PARTNER">
      <DashboardShell
        title="Carrier Dispatch & POD Console"
        subtitle="Execute pickup, transit milestones, encrypted proof uploads, and delivery confirmation"
        navItems={getLogisticsNav("/dashboard/logistics/shipments")}
      >
        <div className="mb-4">
          <Link href="/dashboard/logistics/shipments">
            <Button size="sm" variant="ghost">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Assigned Shipments
            </Button>
          </Link>
        </div>

        {loading && <LoadingState message="Loading carrier dispatch workspace..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadShipment} />}
        {!loading && !error && shipment && (
          <div className="space-y-6">
            <ShipmentSummaryPanel shipment={shipment} perspective="LOGISTICS_PARTNER" />
            <ShipmentStatusTracker
              status={shipment.status}
              statusHistory={shipment.statusHistory}
              isDelayed={shipment.isDelayed}
              delayReason={shipment.delayReason}
              failureReason={shipment.failureReason}
            />
            <PickupConfirmationForm shipment={shipment} onUpdated={setShipment} />
            <TrackingEventForm shipment={shipment} onUpdated={setShipment} />
            <DeliveryProofUpload shipment={shipment} onUpdated={setShipment} />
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
              role="LOGISTICS_PARTNER"
              onReload={loadShipment}
            />
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
