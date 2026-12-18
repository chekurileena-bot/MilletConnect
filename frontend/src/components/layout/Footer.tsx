import React from "react";
import Link from "next/link";
import { Mail, MapPin, ShieldCheck, Sprout } from "lucide-react";

export function Footer() {
  return (
    <footer id="contact" className="border-t border-millet-border bg-white text-millet-ink">
      <div className="h-1 w-full bg-gradient-to-r from-millet-green-dark via-millet-green to-millet-accent" />
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:px-8">
        <div className="space-y-4 lg:col-span-4">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-millet-green text-white">
              <Sprout className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <span className="block text-base font-bold text-millet-ink">MilletConnect</span>
              <span className="block text-xs text-millet-muted">
                India&apos;s Dryland Millet Value Chain
              </span>
            </div>
          </Link>
          <p className="max-w-sm text-sm leading-relaxed text-millet-muted">
            Connecting KYC-verified dryland millet farmers and FPOs directly with D2C food
            brands, institutional buyers, and verified agri-logistics carriers across India.
          </p>
          <div className="space-y-1.5 text-xs text-millet-muted">
            <p className="flex items-center gap-2">
              <MapPin className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
              India • Currency: INR (₹) • Timezone: Asia/Kolkata (IST)
            </p>
            <p className="flex items-center gap-2">
              <Mail className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
              support@milletconnect.in
            </p>
            <p className="flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
              Trade Units: kg • quintal (100 kg) • tonne (1,000 kg)
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-8">
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-millet-green-dark">
              Marketplace
            </h3>
            <ul className="space-y-2 text-sm text-millet-muted">
              <li>
                <Link href="/marketplace" className="hover:text-millet-green">
                  Browse Live Lots
                </Link>
              </li>
              <li>
                <Link href="/marketplace/categories" className="hover:text-millet-green">
                  Millet Varieties
                </Link>
              </li>
              <li>
                <Link href="/marketplace/suppliers" className="hover:text-millet-green">
                  Verified FPOs &amp; Suppliers
                </Link>
              </li>
              <li>
                <Link href="/marketplace?qualityCertified=true" className="hover:text-millet-green">
                  Lab-Certified Grains
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-millet-green-dark">
              Value-Chain Partners
            </h3>
            <ul className="space-y-2 text-sm text-millet-muted">
              <li>
                <Link href="/register?role=FARMER" className="hover:text-millet-green">
                  Farmer / FPO Registration
                </Link>
              </li>
              <li>
                <Link href="/register?role=BUYER" className="hover:text-millet-green">
                  Institutional Buyer Onboarding
                </Link>
              </li>
              <li>
                <Link href="/register?role=LOGISTICS_PARTNER" className="hover:text-millet-green">
                  Logistics Fleet Partner
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-millet-green">
                  Partner Sign In
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-millet-green-dark">
              Platform &amp; Trust
            </h3>
            <ul className="space-y-2 text-sm text-millet-muted">
              <li>
                <Link href="/#about" className="hover:text-millet-green">
                  About MilletConnect
                </Link>
              </li>
              <li>
                <Link href="/#how-it-works" className="hover:text-millet-green">
                  How Trade Works
                </Link>
              </li>
              <li>
                <Link href="/#governance" className="hover:text-millet-green">
                  Privacy &amp; KYC Data Protection
                </Link>
              </li>
              <li>
                <Link href="/#governance" className="hover:text-millet-green">
                  Trade Terms &amp; Traceability
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>

      <div id="governance" className="border-t border-millet-border bg-millet-cream/70 px-4 py-4">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 text-xs text-millet-muted sm:px-6 lg:px-8">
          <p>
            © {new Date().getFullYear()} MilletConnect AgriTech Platform. All trade quotes and
            shipments follow standardized INR (₹) &amp; IST conventions.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <span>Encrypted KYC Governance</span>
            <span>QR Batch Provenance</span>
            <span>RBAC Protected Workspaces</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
