"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  LayoutDashboard,
  LogOut,
  Menu,
  Sprout,
  X,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { ROLE_LABELS } from "@/lib/constants";
import type { VerificationStatus } from "@/types/auth";
import { Badge, VerificationBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { NotificationCenter } from "@/components/commerce/NotificationCenter";

export interface NavItem {
  label: string;
  href?: string;
  icon: LucideIcon;
  active?: boolean;
  phaseTag?: string;
}

export function DashboardShell({
  title,
  subtitle,
  navItems,
  verificationStatus,
  children,
}: {
  title: string;
  subtitle: string;
  navItems: NavItem[];
  verificationStatus?: VerificationStatus;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  async function handleLogout() {
    await logout();
    router.push("/login");
  }

  const sidebarContent = (
    <div className="flex h-full min-h-0 flex-col justify-between p-4">
      <div className="flex min-h-0 flex-1 flex-col">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 rounded-xl px-2 py-2 hover:bg-millet-cream/80">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-millet-green text-white shadow-sm">
            <Sprout className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <span className="block text-sm font-bold text-millet-ink">MilletConnect</span>
            <span className="block text-[11px] font-medium text-millet-green">
              {user ? ROLE_LABELS[user.role] : "Workspace"}
            </span>
          </div>
        </Link>

        <nav className="mt-4 min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1" aria-label="Dashboard navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            if (item.href && !item.phaseTag) {
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={() => setSidebarOpen(false)}
                  className={`flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                    item.active
                      ? "bg-millet-green text-white shadow-sm"
                      : "text-millet-muted hover:bg-millet-sage-soft/70 hover:text-millet-green-dark"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {item.label}
                  </span>
                </Link>
              );
            }

            return (
              <div
                key={item.label}
                className="flex items-center justify-between rounded-xl px-3 py-2 text-sm text-millet-muted/75"
                title={`Scheduled for ${item.phaseTag}`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </span>
                {item.phaseTag && (
                  <span className="rounded-full bg-millet-cream-deep px-2 py-0.5 text-[10px] font-semibold text-millet-muted">
                    {item.phaseTag}
                  </span>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      <div className="mt-3 shrink-0 space-y-2.5 border-t border-millet-border pt-3">
        <div className="rounded-xl border border-millet-border/80 bg-millet-cream p-3 text-xs">
          <p className="font-semibold text-millet-ink">{user?.fullName}</p>
          <p className="truncate text-millet-muted">{user?.email}</p>
          <p className="mt-1 text-[11px] font-medium text-millet-green">
            India • ₹ INR • Asia/Kolkata
          </p>
        </div>
        <Button variant="outline" size="sm" className="w-full justify-start" onClick={handleLogout}>
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign Out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-millet-cream text-millet-ink">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 overflow-y-auto border-r border-millet-border bg-white lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/30"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="absolute right-3 top-3 rounded-lg p-1.5 text-millet-muted hover:bg-millet-cream"
              aria-label="Close sidebar"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-millet-border bg-white/95 px-4 py-3.5 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="rounded-lg border border-millet-border p-2 text-millet-ink hover:bg-millet-cream lg:hidden"
                aria-label="Open dashboard menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div>
                <h1 className="text-lg font-bold tracking-tight text-millet-ink sm:text-xl">
                  {title}
                </h1>
                <p className="text-xs text-millet-muted sm:text-sm">{subtitle}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {verificationStatus && <VerificationBadge status={verificationStatus} />}
              <Badge tone="cream" icon={<LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />}>
                {user ? ROLE_LABELS[user.role] : ""}
              </Badge>
              <NotificationCenter />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
