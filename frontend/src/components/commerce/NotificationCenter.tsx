"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, Bell, CheckCheck, ExternalLink, RefreshCw, Truck } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatISTDate } from "@/lib/formatters";
import type { NotificationItem, UserRole } from "@/types/auth";
import { Button } from "@/components/ui/Button";

function getShipmentRouteForRole(role: UserRole | undefined, shipmentId: string): string | null {
  switch (role) {
    case "FARMER":
      return `/dashboard/farmer/shipments/${shipmentId}`;
    case "BUYER":
      return `/dashboard/buyer/shipments/${shipmentId}`;
    case "LOGISTICS_PARTNER":
      return `/dashboard/logistics/shipments/${shipmentId}`;
    case "ADMIN":
      return `/dashboard/admin/shipments/${shipmentId}`;
    default:
      return null;
  }
}

function getOrderRouteForRole(role: UserRole | undefined, orderId: string): string | null {
  if (role === "FARMER") return `/dashboard/farmer/orders/${orderId}`;
  if (role === "BUYER") return `/dashboard/buyer/orders/${orderId}`;
  if (role === "ADMIN") return `/dashboard/admin/orders`;
  return null;
}

export function NotificationCenter() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [filterMode, setFilterMode] = useState<"ALL" | "SHIPMENTS">("ALL");
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        notifications: NotificationItem[];
        unreadCount: number;
      }>("/notifications");
      setNotifications(res.data.notifications);
      setUnreadCount(res.data.unreadCount);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load notifications."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    loadNotifications();
  }, [user, loadNotifications]);

  async function markRead(id: string) {
    setError(null);
    try {
      await apiFetch(`/notifications/${id}/read`, { method: "PATCH" });
      await loadNotifications();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not mark notification read."
      );
    }
  }

  async function markAllRead() {
    setError(null);
    try {
      await apiFetch("/notifications/read-all", { method: "PATCH" });
      await loadNotifications();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not mark all notifications read."
      );
    }
  }

  const visibleNotifications = useMemo(() => {
    if (filterMode === "SHIPMENTS") {
      return notifications.filter(
        (n) => n.entityType === "Shipment" || n.type.startsWith("SHIPMENT_")
      );
    }
    return notifications;
  }, [notifications, filterMode]);

  const shipmentUnreadCount = useMemo(
    () =>
      notifications.filter(
        (n) => !n.isRead && (n.entityType === "Shipment" || n.type.startsWith("SHIPMENT_"))
      ).length,
    [notifications]
  );

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          const nextOpen = !open;
          setOpen(nextOpen);
          if (nextOpen) loadNotifications();
        }}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative rounded-lg border border-millet-border bg-white p-2 text-millet-ink hover:bg-millet-cream"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            data-testid="notification-unread-badge"
            className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-millet-green px-1 text-[10px] font-bold text-white"
          >
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 rounded-xl border border-millet-border bg-white shadow-lg sm:w-96">
          <div className="flex items-center justify-between border-b border-millet-border px-4 py-2.5">
            <span className="text-xs font-bold text-millet-ink">
              Notifications ({unreadCount} unread)
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={loadNotifications}
                aria-label="Refresh notifications"
                className="rounded p-1 text-millet-muted hover:bg-millet-cream hover:text-millet-ink"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              </button>
              {unreadCount > 0 && (
                <Button size="sm" variant="ghost" onClick={markAllRead}>
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark all read
                </Button>
              )}
            </div>
          </div>

          <div className="flex border-b border-millet-border bg-millet-cream/40 px-3 py-1.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setFilterMode("ALL")}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                filterMode === "ALL"
                  ? "bg-white font-semibold text-millet-green shadow-sm"
                  : "text-millet-muted hover:text-millet-ink"
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("SHIPMENTS")}
              className={`ml-1.5 inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${
                filterMode === "SHIPMENTS"
                  ? "bg-white font-semibold text-millet-green shadow-sm"
                  : "text-millet-muted hover:text-millet-ink"
              }`}
            >
              <Truck className="h-3 w-3" aria-hidden="true" />
              Shipments {shipmentUnreadCount > 0 ? `(${shipmentUnreadCount})` : ""}
            </button>
          </div>

          {error && (
            <div className="flex items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <span className="flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {error}
              </span>
              <button
                type="button"
                onClick={loadNotifications}
                className="font-semibold underline"
              >
                Retry
              </button>
            </div>
          )}

          <div className="max-h-80 divide-y divide-millet-border overflow-y-auto">
            {visibleNotifications.length === 0 ? (
              <p className="p-4 text-center text-xs text-millet-muted">
                {filterMode === "SHIPMENTS"
                  ? "No shipment notifications yet."
                  : "No notifications yet."}
              </p>
            ) : (
              visibleNotifications.slice(0, 20).map((n) => {
                const targetHref =
                  n.entityType === "Shipment" && n.entityId
                    ? getShipmentRouteForRole(user?.role, n.entityId)
                    : n.entityType === "PurchaseOrder" && n.entityId
                      ? getOrderRouteForRole(user?.role, n.entityId)
                      : null;

                return (
                  <div
                    key={n.id}
                    className={`p-3 text-xs ${n.isRead ? "bg-white" : "bg-millet-sage-soft/50"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-millet-ink">{n.title}</p>
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => markRead(n.id)}
                          className="shrink-0 text-[11px] font-semibold text-millet-green hover:underline"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-millet-muted">{n.message}</p>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-[10px] text-millet-muted">
                        {formatISTDate(n.createdAt)} IST
                      </span>
                      {targetHref && (
                        <Link
                          href={targetHref}
                          onClick={() => setOpen(false)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-millet-green hover:underline"
                        >
                          View {n.entityType === "Shipment" ? "Shipment" : "Order"}
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
