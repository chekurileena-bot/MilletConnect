"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { getAdminNav } from "@/lib/role-nav";
import type { ShipmentRecord } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { DeliveryProofUpload } from "@/components/logistics/DeliveryProofUpload";
import { LogisticsAssignmentPanel } from "@/components/logistics/LogisticsAssignmentPanel";
import { PickupConfirmationForm } from "@/components/logistics/PickupConfirmationForm";
import { ShipmentDocumentViewer } from "@/components/logistics/ShipmentDocumentViewer";
import { ShipmentExceptionPanel } from "@/components/logistics/ShipmentExceptionPanel";
import { ShipmentStatusTracker } from "@/components/logistics/ShipmentStatusTracker";
import { ShipmentSummaryPanel } from "@/components/logistics/ShipmentSummaryPanel";
import { ShipmentTimeline } from "@/components/logistics/ShipmentTimeline";
import { TrackingEventForm } from "@/components/logistics/TrackingEventForm";
import { Button } from "@/components/ui/Button";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function AdminShipmentDetailPage() {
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
      setError(err instanceof ApiClientError ? err.message : "Failed to load shipment record.");
    } finally {
      setLoading(false);
    }
  }, [shipmentId]);

  useEffect(() => {
    loadShipment();
  }, [loadShipment]);

  return (
    <RoleGuard allowedRole="ADMIN">
      <DashboardShell
        title="Admin Shipment Audit & Controls"
        subtitle="Manage partner assignments, review tracking history, access evidence, and resolve exceptions"
        navItems={getAdminNav("/dashboard/admin/shipments")}
        verificationStatus="VERIFIED"
      >
        <div className="mb-4">
          <Link href="/dashboard/admin/shipments">
            <Button size="sm" variant="ghost">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Platform Shipments
            </Button>
          </Link>
        </div>

        {loading && <LoadingState message="Loading shipment audit details..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadShipment} />}
        {!loading && !error && shipment && (
          <div className="space-y-6">
            <ShipmentSummaryPanel shipment={shipment} perspective="ADMIN" />
            <ShipmentStatusTracker
              status={shipment.status}
              statusHistory={shipment.statusHistory}
              isDelayed={shipment.isDelayed}
              delayReason={shipment.delayReason}
              failureReason={shipment.failureReason}
            />
            <LogisticsAssignmentPanel shipment={shipment} onUpdated={setShipment} />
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
              role="ADMIN"
              onReload={loadShipment}
            />
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
