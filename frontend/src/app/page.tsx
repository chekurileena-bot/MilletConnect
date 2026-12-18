"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Handshake,
  MapPin,
  QrCode,
  ShieldCheck,
  Sprout,
  Tractor,
  Truck,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { INITIAL_MILLET_VARIETIES } from "@/lib/constants";
import { formatINR, formatWeightFromKg } from "@/lib/formatters";
import { MILLET_VARIETY_IMAGES, PLATFORM_IMAGES } from "@/lib/millet-images";
import type { MarketplaceFeaturedData } from "@/types/auth";
import { AgriImage } from "@/components/ui/AgriImage";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { SupplierVerificationBadge } from "@/components/marketplace/SupplierVerificationBadge";

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "Farmers List Certified Harvests",
    description:
      "KYC-verified farmers and FPOs publish Ragi, Jowar, Bajra, Foxtail, Little, and Kodo millet lots in kg, quintals, or tonnes with lab reports.",
    image: PLATFORM_IMAGES.farmersInspecting,
    icon: Sprout,
  },
  {
    step: "02",
    title: "Buyers Discover & Negotiate Prices",
    description:
      "D2C food brands and institutional buyers filter by region, grain grade, and organic status, request bulk quotes in ₹ INR, and confirm orders.",
    image: PLATFORM_IMAGES.warehouseStorage,
    icon: Handshake,
  },
  {
    step: "03",
    title: "Orders Fulfilled with Shipment Tracking",
    description:
      "Verified agri-logistics partners collect cargo at farm gates or warehouses with pickup/delivery proofs, exception handling, and QR traceability.",
    image: PLATFORM_IMAGES.logisticsTransport,
    icon: Truck,
  },
];

const WHY_MILLETCONNECT = [
  {
    title: "Verified Farmer & FPO Profiles",
    description: "Every active supplier completes encrypted KYC verification and Admin review before listing crops.",
    icon: BadgeCheck,
    status: "Live",
  },
  {
    title: "Lab Quality Certification",
    description: "Moisture %, grain purity, foreign matter, and grade certificates audited by platform admins.",
    icon: ClipboardCheck,
    status: "Live",
  },
  {
    title: "Transparent Bulk Price Negotiation",
    description: "Structured quotation requests, counteroffers, and downloadable INR PDF quotations.",
    icon: Handshake,
    status: "Live",
  },
  {
    title: "QR-Based Batch Traceability",
    description: "Public provenance pages exposing harvest origin, warehouse storage, and verified grade.",
    icon: QrCode,
    status: "Live",
  },
  {
    title: "End-to-End Shipment Tracking",
    description: "Partner assignment, pickup scheduling, transit checkpoints, and encrypted Proof of Delivery.",
    icon: Truck,
    status: "Live",
  },
  {
    title: "Gateway Settlements & Payouts",
    description: "Auditable integer-paise payment ledger architecture designed for upcoming Phase 7 rollout.",
    icon: ShieldCheck,
    status: "Phase 7 Architecture Ready",
  },
];

const STAKEHOLDER_CARDS = [
  {
    title: "Dryland Farmers & FPOs",
    description:
      "List harvested millet batches in kg, quintals, or tonnes, upload lab reports, and negotiate bulk contracts directly.",
    icon: Tractor,
    cta: "Join as a Farmer",
    href: "/register?role=FARMER",
  },
  {
    title: "D2C & Institutional Buyers",
    description:
      "Source traceable dryland grains directly from verified clusters with multi-lot comparison and bulk fulfillment.",
    icon: Building2,
    cta: "Register as Buyer",
    href: "/register?role=BUYER",
  },
  {
    title: "Logistics Partners",
    description:
      "Manage assigned bulk pickups, update highway & warehouse transit milestones, and submit encrypted POD evidence.",
    icon: Truck,
    cta: "Join as Logistics Partner",
    href: "/register?role=LOGISTICS_PARTNER",
  },
  {
    title: "Platform Governance",
    description:
      "Admin oversight across KYC approvals, quality certification audits, dispute reviews, and fleet dispatches.",
    icon: ShieldCheck,
    cta: "Admin Sign In",
    href: "/login",
  },
];

export default function HomePage() {
  const [featured, setFeatured] = useState<MarketplaceFeaturedData | null>(null);

  useEffect(() => {
    apiFetch<MarketplaceFeaturedData>("/marketplace/featured", { skipAuthRefresh: true })
      .then((res) => setFeatured(res.data))
      .catch(() => {
        // Public preview still renders gracefully with baseline catalog definitions
      });
  }, []);

  const totalActiveListings = featured
    ? featured.categories.reduce((acc, c) => acc + c.activeListingCount, 0)
    : null;
  const totalAvailableKg = featured
    ? featured.categories.reduce((acc, c) => acc + c.availableQtyKg, 0)
    : null;
  const featuredSupplierCount = featured ? featured.featuredSuppliers.length : null;
  const certifiedLotCount = featured ? featured.certifiedListings.length : null;

  return (
    <div className="min-h-screen bg-millet-cream text-millet-ink">
      <Navbar />

      {/* Photographic Hero Section */}
      <section className="relative overflow-hidden border-b border-millet-border bg-millet-green-dark">
        <div className="absolute inset-0">
          <AgriImage
            src={PLATFORM_IMAGES.heroHarvest.src}
            alt={PLATFORM_IMAGES.heroHarvest.alt}
            priority
            sizes="100vw"
            className="opacity-45"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#164B35]/95 via-[#164B35]/80 to-[#164B35]/50" />
        </div>

        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-24">
          <div className="space-y-6 lg:col-span-7">
            <Badge
              tone="gold"
              icon={<Sprout className="h-3.5 w-3.5" aria-hidden="true" />}
              className="bg-[#FDF6E7]/95"
            >
              India&apos;s Climate-Resilient Millet B2B Marketplace
            </Badge>

            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl sm:leading-[1.12]">
              Connecting India&apos;s Millet Farmers:{" "}
              <span className="text-[#F5D07B]">Direct farm-to-brand sourcing</span> for global
              opportunities.
            </h1>

            <p className="max-w-2xl text-base leading-relaxed text-[#E8F3E9] sm:text-lg">
              Discover quality-certified dryland millets, connect directly with KYC-verified
              farmers and FPOs, negotiate transparent ₹ INR bulk pricing, and track every shipment
              from farm gate to buyer warehouse.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link href="/marketplace">
                <Button
                  size="lg"
                  className="bg-millet-accent text-millet-ink hover:bg-[#c89333] font-semibold"
                >
                  Explore Marketplace
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
              <Link href="/register?role=FARMER">
                <Button
                  variant="outline"
                  size="lg"
                  className="border-white/40 bg-white/10 text-white backdrop-blur-sm hover:bg-white hover:text-millet-green-dark"
                >
                  Join as a Farmer
                </Button>
              </Link>
            </div>

            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 text-xs font-medium text-[#E8F3E9]">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-[#F5D07B]" aria-hidden="true" />
                Verified Farmer &amp; FPO KYC
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-[#F5D07B]" aria-hidden="true" />
                Units: kg • quintal • tonne
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-[#F5D07B]" aria-hidden="true" />
                INR (₹) • Asia/Kolkata (IST)
              </span>
            </div>
          </div>

          <div className="lg:col-span-5">
            <Card className="overflow-hidden border-white/20 bg-white/95 shadow-xl backdrop-blur">
              <div className="relative h-44 w-full overflow-hidden border-b border-millet-border">
                <AgriImage
                  src={PLATFORM_IMAGES.farmersInspecting.src}
                  alt={PLATFORM_IMAGES.farmersInspecting.alt}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                <p className="absolute bottom-3 left-4 text-xs font-semibold uppercase tracking-wider text-white">
                  Direct Dryland Value Chain
                </p>
              </div>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-millet-cream p-3.5">
                    <p className="text-[11px] font-medium text-millet-muted">Millet Varieties</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-millet-green-dark">
                      {featured ? featured.categories.length : INITIAL_MILLET_VARIETIES.length}
                    </p>
                    <p className="text-[11px] text-millet-green">Ragi to Kodo</p>
                  </div>
                  <div className="rounded-xl bg-millet-cream p-3.5">
                    <p className="text-[11px] font-medium text-millet-muted">Active Trade Lots</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-millet-green-dark">
                      {totalActiveListings !== null ? totalActiveListings : "Live"}
                    </p>
                    <p className="text-[11px] text-millet-green">
                      {totalAvailableKg !== null && totalAvailableKg > 0
                        ? formatWeightFromKg(totalAvailableKg, "QUINTAL")
                        : "PostgreSQL Synced"}
                    </p>
                  </div>
                </div>
                <div className="rounded-xl border border-millet-border bg-millet-sage-soft/70 p-3.5 text-xs text-millet-ink">
                  <p className="font-semibold text-millet-green-dark">
                    Standardized Indian Agri-Trade Controls
                  </p>
                  <p className="mt-1 text-millet-muted">
                    Encrypted KYC onboarding, lab quality audit, row-locked batch stock, and
                    role-scoped shipment tracking across all 4 workspaces.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Live Trust Indicators Strip */}
      <section className="border-b border-millet-border bg-white">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-4 px-4 py-6 sm:px-6 lg:grid-cols-4 lg:px-8">
          <div className="rounded-xl bg-millet-cream/70 px-4 py-3">
            <p className="text-xs font-medium text-millet-muted">Available Millet Varieties</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-millet-green-dark">
              {featured ? featured.categories.length : 6} Climate-Resilient Crops
            </p>
          </div>
          <div className="rounded-xl bg-millet-cream/70 px-4 py-3">
            <p className="text-xs font-medium text-millet-muted">Verified Farmers &amp; FPOs</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-millet-green-dark">
              {featuredSupplierCount !== null
                ? `${featuredSupplierCount} Featured Cluster${featuredSupplierCount === 1 ? "" : "s"}`
                : "Admin KYC Verified"}
            </p>
          </div>
          <div className="rounded-xl bg-millet-cream/70 px-4 py-3">
            <p className="text-xs font-medium text-millet-muted">Active Marketplace Lots</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-millet-green-dark">
              {totalActiveListings !== null
                ? `${totalActiveListings} Live Listing${totalActiveListings === 1 ? "" : "s"}`
                : "Real-Time Inventory"}
            </p>
          </div>
          <div className="rounded-xl bg-millet-cream/70 px-4 py-3">
            <p className="text-xs font-medium text-millet-muted">Quality-Certified Lots</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-millet-green-dark">
              {certifiedLotCount !== null
                ? `${certifiedLotCount} Lab-Verified`
                : "Approved Lab Reports"}
            </p>
          </div>
        </div>
      </section>

      {/* Featured 6 Millet Varieties */}
      <section id="varieties" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow="Supported Crops"
          title="Initial Millet Varieties"
          description="Six nutrient-dense dryland crops curated for B2B bulk sourcing with standardized moisture grading and QR batch traceability."
          action={
            <Link href="/marketplace/categories">
              <Button variant="outline" size="sm">
                View All Categories
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Link>
          }
        />

        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {INITIAL_MILLET_VARIETIES.map((variety) => {
            const photo = MILLET_VARIETY_IMAGES[variety.code];
            const liveCat = featured?.categories.find((c) => c.code === variety.code);
            return (
              <Card
                key={variety.code}
                className="group overflow-hidden hover:border-millet-green/40 hover:shadow-md"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-millet-border bg-millet-cream">
                  <AgriImage
                    src={photo.src}
                    alt={photo.alt}
                    className="transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute left-3 top-3">
                    <Badge tone="cream" className="bg-white/95 shadow-sm">
                      {variety.code}
                    </Badge>
                  </div>
                </div>
                <CardContent className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-millet-ink">{variety.commonName}</h3>
                      <p className="text-xs font-semibold text-millet-green">
                        {variety.englishName}
                      </p>
                    </div>
                    <span className="text-[11px] italic text-millet-muted">
                      {variety.botanicalName}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-millet-muted">{variety.highlight}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-millet-border/70 pt-3 text-xs">
                    {liveCat && liveCat.activeListingCount > 0 ? (
                      <div className="space-y-0.5">
                        <p className="font-semibold text-millet-green-dark">
                          {formatWeightFromKg(liveCat.availableQtyKg, "QUINTAL")} available
                        </p>
                        {liveCat.minPricePerKgInr !== null && (
                          <p className="text-millet-muted">
                            From {formatINR(liveCat.minPricePerKgInr)}/kg
                          </p>
                        )}
                      </div>
                    ) : (
                      <span className="text-millet-muted">Direct FPO sourcing enabled</span>
                    )}
                    <Link href={`/marketplace?milletType=${variety.code}`}>
                      <Button variant="secondary" size="sm">
                        View Details
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="border-y border-millet-border bg-white py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <SectionHeading
            eyebrow="Three-Step Value Chain"
            title="How MilletConnect Works"
            description="From harvest grading to tracked bulk delivery, every transaction stays auditable, transparent, and role-protected."
            align="center"
          />

          <div className="mt-10 grid gap-6 lg:grid-cols-3">
            {HOW_IT_WORKS_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.step} className="overflow-hidden bg-millet-cream/40">
                  <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-millet-border">
                    <AgriImage src={item.image.src} alt={item.image.alt} />
                    <span className="absolute left-3 top-3 rounded-lg bg-millet-green-dark px-2.5 py-1 text-xs font-bold text-white shadow-sm">
                      Step {item.step}
                    </span>
                  </div>
                  <CardContent className="space-y-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-millet-sage-soft text-millet-green">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <h3 className="text-base font-bold text-millet-ink">{item.title}</h3>
                    </div>
                    <p className="text-sm leading-relaxed text-millet-muted">{item.description}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* About / Why MilletConnect */}
      <section id="about" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid items-center gap-10 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-5">
            <SectionHeading
              eyebrow="Why MilletConnect?"
              title="Built for Trust in Indian Agri-Commerce"
              description="Dryland millet growers deserve direct market discovery, and health-food brands need dependable quality documentation."
            />
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-millet-border shadow-sm">
              <AgriImage
                src={PLATFORM_IMAGES.milletProducts.src}
                alt={PLATFORM_IMAGES.milletProducts.alt}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
            {WHY_MILLETCONNECT.map((feat) => {
              const Icon = feat.icon;
              return (
                <Card key={feat.title} className="hover:border-millet-green/35">
                  <CardContent className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-millet-sage-soft text-millet-green-dark">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <Badge tone={feat.status === "Live" ? "green" : "gold"}>
                        {feat.status}
                      </Badge>
                    </div>
                    <h3 className="text-base font-bold text-millet-ink">{feat.title}</h3>
                    <p className="text-sm leading-relaxed text-millet-muted">
                      {feat.description}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Featured Verified Farmers / Suppliers (Public Permitted Fields Only) */}
      <section className="border-t border-millet-border bg-white/80 py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <SectionHeading
            eyebrow="Verified Producer Clusters"
            title="Featured Farmers &amp; FPO Suppliers"
            description="Public supplier profiles approved via Admin KYC verification. Private contact details and KYC documents are never exposed."
            action={
              <Link href="/marketplace/suppliers">
                <Button variant="outline" size="sm">
                  Explore Suppliers
                </Button>
              </Link>
            }
          />

          {featured && featured.featuredSuppliers.length > 0 ? (
            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {featured.featuredSuppliers.slice(0, 6).map((sup) => (
                <Card key={sup.id} className="hover:border-millet-green/40 hover:shadow-md">
                  <CardContent className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-millet-ink">{sup.farmOrFpoName}</h3>
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-millet-muted">
                          <MapPin className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
                          {sup.district}, {sup.state}
                        </p>
                      </div>
                      <SupplierVerificationBadge
                        status={sup.verificationStatus}
                        isFpo={sup.isFpo}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {sup.primaryMillets.map((m) => (
                        <Badge key={m} tone="cream">
                          {m}
                        </Badge>
                      ))}
                    </div>
                    <div className="flex items-center justify-between border-t border-millet-border/70 pt-3 text-xs">
                      <span className="font-medium text-millet-muted">
                        {sup.activeListingCount ?? 0} active lot(s)
                      </span>
                      <Link
                        href={`/marketplace/suppliers/${sup.id}`}
                        className="font-semibold text-millet-green hover:underline"
                      >
                        View Supplier Profile →
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="mt-8 bg-millet-cream/50">
              <CardContent className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="font-semibold text-millet-ink">
                    Verified supplier spotlights appear dynamically as FPO profiles go live
                  </p>
                  <p className="text-sm text-millet-muted">
                    Browse all approved producer organizations directly inside the Marketplace
                    Suppliers directory.
                  </p>
                </div>
                <Link href="/marketplace/suppliers">
                  <Button variant="secondary" size="sm">
                    Open Suppliers Directory
                  </Button>
                </Link>
              </CardContent>
            </Card>
          )}
        </div>
      </section>

      {/* Stakeholder Workspaces */}
      <section id="roles" className="border-t border-millet-border bg-millet-cream py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <SectionHeading
            eyebrow="Role-Based Platform"
            title="Dedicated Workspaces for Every Value-Chain Partner"
            description="Every role operates inside an RBAC-protected workspace tailored to its procurement, farm, dispatch, or audit responsibilities."
          />

          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {STAKEHOLDER_CARDS.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.title} className="flex flex-col justify-between bg-white">
                  <CardContent className="flex h-full flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-millet-sage-soft text-millet-green-dark">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <h3 className="text-base font-bold text-millet-ink">{item.title}</h3>
                      <p className="text-sm leading-relaxed text-millet-muted">
                        {item.description}
                      </p>
                    </div>
                    <Link href={item.href}>
                      <Button variant="secondary" size="sm" className="w-full">
                        {item.cta}
                      </Button>
                    </Link>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
