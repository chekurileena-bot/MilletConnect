import {
  AlertTriangle,
  BarChart3,
  Bookmark,
  Boxes,
  ClipboardCheck,
  CreditCard,
  FileText,
  GitCompare,
  Handshake,
  Heart,
  IndianRupee,
  LayoutDashboard,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  Truck,
} from "lucide-react";
import type { NavItem } from "@/components/layout/DashboardShell";

export function getFarmerNav(activeHref: string): NavItem[] {
  return [
    { label: "Overview", href: "/dashboard/farmer", icon: LayoutDashboard, active: activeHref === "/dashboard/farmer" },
    { label: "Onboarding & KYC", href: "/dashboard/farmer/onboarding", icon: ShieldCheck, active: activeHref === "/dashboard/farmer/onboarding" },
    { label: "Crop Listings", href: "/dashboard/farmer/crops", icon: Sprout, active: activeHref === "/dashboard/farmer/crops" },
    { label: "Inventory Batches", href: "/dashboard/farmer/batches", icon: Boxes, active: activeHref.startsWith("/dashboard/farmer/batches") },
    { label: "Incoming Requests", href: "/dashboard/farmer/requests", icon: FileText, active: activeHref === "/dashboard/farmer/requests" },
    { label: "Negotiations", href: "/dashboard/farmer/negotiations", icon: Handshake, active: activeHref === "/dashboard/farmer/negotiations" },
    { label: "Bulk Orders", href: "/dashboard/farmer/orders", icon: ShoppingBag, active: activeHref.startsWith("/dashboard/farmer/orders") },
    { label: "Shipments", href: "/dashboard/farmer/shipments", icon: Truck, active: activeHref.startsWith("/dashboard/farmer/shipments") },
    { label: "Earnings & Payouts", href: "/dashboard/farmer/earnings", icon: CreditCard, active: activeHref.startsWith("/dashboard/farmer/earnings") },
  ];
}

export function getBuyerNav(activeHref: string): NavItem[] {
  return [
    { label: "Overview", href: "/dashboard/buyer", icon: LayoutDashboard, active: activeHref === "/dashboard/buyer" },
    { label: "Onboarding & KYC", href: "/dashboard/buyer/onboarding", icon: ShieldCheck, active: activeHref === "/dashboard/buyer/onboarding" },
    { label: "Marketplace", href: "/dashboard/buyer/marketplace", icon: Search, active: activeHref === "/dashboard/buyer/marketplace" },
    { label: "Favourites", href: "/dashboard/buyer/favourites", icon: Heart, active: activeHref === "/dashboard/buyer/favourites" },
    { label: "Compare Crops", href: "/dashboard/buyer/compare", icon: GitCompare, active: activeHref === "/dashboard/buyer/compare" },
    { label: "Saved Searches", href: "/dashboard/buyer/saved-searches", icon: Bookmark, active: activeHref === "/dashboard/buyer/saved-searches" },
    { label: "Quotations", href: "/dashboard/buyer/quotations", icon: FileText, active: activeHref === "/dashboard/buyer/quotations" },
    { label: "Negotiations", href: "/dashboard/buyer/negotiations", icon: Handshake, active: activeHref === "/dashboard/buyer/negotiations" },
    { label: "Bulk Orders", href: "/dashboard/buyer/orders", icon: ShoppingBag, active: activeHref.startsWith("/dashboard/buyer/orders") && !activeHref.endsWith("/checkout") },
    { label: "Payments", href: "/dashboard/buyer/payments", icon: CreditCard, active: activeHref.startsWith("/dashboard/buyer/payments") || activeHref.endsWith("/checkout") },
    { label: "Refunds", href: "/dashboard/buyer/refunds", icon: RefreshCw, active: activeHref.startsWith("/dashboard/buyer/refunds") },
    { label: "Shipments", href: "/dashboard/buyer/shipments", icon: Truck, active: activeHref.startsWith("/dashboard/buyer/shipments") },
  ];
}

export function getLogisticsNav(activeHref: string): NavItem[] {
  return [
    { label: "Overview", href: "/dashboard/logistics", icon: LayoutDashboard, active: activeHref === "/dashboard/logistics" },
    { label: "Onboarding & KYC", href: "/dashboard/logistics/onboarding", icon: ShieldCheck, active: activeHref === "/dashboard/logistics/onboarding" },
    { label: "Shipments", href: "/dashboard/logistics/shipments", icon: Truck, active: activeHref.startsWith("/dashboard/logistics/shipments") },
  ];
}

export function getAdminNav(activeHref: string): NavItem[] {
  return [
    { label: "Overview", href: "/dashboard/admin", icon: LayoutDashboard, active: activeHref === "/dashboard/admin" },
    { label: "KYC Approvals", href: "/dashboard/admin/verifications", icon: ShieldCheck, active: activeHref.startsWith("/dashboard/admin/verifications") },
    { label: "Cert Audits", href: "/dashboard/admin/quality", icon: ClipboardCheck, active: activeHref === "/dashboard/admin/quality" },
    { label: "Orders & Quotes", href: "/dashboard/admin/orders", icon: ShoppingBag, active: activeHref === "/dashboard/admin/orders" },
    { label: "Disputes", href: "/dashboard/admin/disputes", icon: AlertTriangle, active: activeHref === "/dashboard/admin/disputes" },
    { label: "Shipments", href: "/dashboard/admin/shipments", icon: Truck, active: activeHref.startsWith("/dashboard/admin/shipments") },
    { label: "Exceptions", href: "/dashboard/admin/shipment-exceptions", icon: ShieldAlert, active: activeHref === "/dashboard/admin/shipment-exceptions" },
    { label: "Reconciliation", href: "/dashboard/admin/reconciliation", icon: RefreshCw, active: activeHref === "/dashboard/admin/reconciliation" },
    { label: "Refunds", href: "/dashboard/admin/refunds", icon: CreditCard, active: activeHref.startsWith("/dashboard/admin/refunds") },
    { label: "Settlements", href: "/dashboard/admin/settlements", icon: Handshake, active: activeHref.startsWith("/dashboard/admin/settlements") },
    { label: "Financial Ops", href: "/dashboard/admin/finance", icon: IndianRupee, active: activeHref.startsWith("/dashboard/admin/finance") },
    { label: "Analytics", icon: BarChart3, phaseTag: "Phase 8" },
  ];
}
