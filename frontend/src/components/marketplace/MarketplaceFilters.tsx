"use client";

import React from "react";
import { SlidersHorizontal, RotateCcw } from "lucide-react";
import {
  GRAIN_GRADE_LABELS,
  HARVEST_SEASON_LABELS,
  INDIAN_STATES,
  INITIAL_MILLET_VARIETIES,
} from "@/lib/constants";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";

export interface MarketplaceFilterState {
  milletType: string;
  state: string;
  harvestSeason: string;
  grainGrade: string;
  minPricePerKg: string;
  maxPricePerKg: string;
  minAvailableKg: string;
  maxMoqKg: string;
  organicVerified: string;
  qualityCertified: string;
  inStockOnly: boolean;
  sort: string;
}

export const DEFAULT_MARKETPLACE_FILTERS: MarketplaceFilterState = {
  milletType: "",
  state: "",
  harvestSeason: "",
  grainGrade: "",
  minPricePerKg: "",
  maxPricePerKg: "",
  minAvailableKg: "",
  maxMoqKg: "",
  organicVerified: "",
  qualityCertified: "",
  inStockOnly: false,
  sort: "recent",
};

export function MarketplaceFilters({
  filters,
  onChange,
  onReset,
}: {
  filters: MarketplaceFilterState;
  onChange: (patch: Partial<MarketplaceFilterState>) => void;
  onReset: () => void;
}) {
  return (
    <Card>
      <CardHeader
        title="Filter & Sort"
        description="Refine verified millet lots"
        action={
          <Button type="button" variant="ghost" size="sm" onClick={onReset}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset
          </Button>
        }
      />
      <CardContent className="space-y-4 text-xs">
        <div className="space-y-1">
          <label htmlFor="filter-sort" className="flex items-center gap-1.5 font-semibold text-millet-ink">
            <SlidersHorizontal className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
            Sort By
          </label>
          <select
            id="filter-sort"
            value={filters.sort}
            onChange={(e) => onChange({ sort: e.target.value })}
            className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
          >
            <option value="recent">Recently Listed</option>
            <option value="price_asc">Lowest Price (INR/kg)</option>
            <option value="price_desc">Highest Price (INR/kg)</option>
            <option value="qty_desc">Highest Available Quantity</option>
            <option value="quality_desc">Best Quality Grade</option>
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="filter-millet" className="block font-semibold text-millet-ink">
            Millet Variety
          </label>
          <select
            id="filter-millet"
            value={filters.milletType}
            onChange={(e) => onChange({ milletType: e.target.value })}
            className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
          >
            <option value="">All Varieties</option>
            {INITIAL_MILLET_VARIETIES.map((v) => (
              <option key={v.code} value={v.code}>
                {v.commonName} ({v.englishName})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="filter-state" className="block font-semibold text-millet-ink">
            Supplier State
          </label>
          <select
            id="filter-state"
            value={filters.state}
            onChange={(e) => onChange({ state: e.target.value })}
            className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
          >
            <option value="">All States</option>
            {INDIAN_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label htmlFor="filter-min-price" className="block font-semibold text-millet-ink">
              Min ₹/kg
            </label>
            <input
              id="filter-min-price"
              type="number"
              min="0"
              placeholder="20"
              value={filters.minPricePerKg}
              onChange={(e) => onChange({ minPricePerKg: e.target.value })}
              className="w-full rounded-lg border border-millet-border bg-white px-2.5 py-1.5 text-xs text-millet-ink"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="filter-max-price" className="block font-semibold text-millet-ink">
              Max ₹/kg
            </label>
            <input
              id="filter-max-price"
              type="number"
              min="0"
              placeholder="150"
              value={filters.maxPricePerKg}
              onChange={(e) => onChange({ maxPricePerKg: e.target.value })}
              className="w-full rounded-lg border border-millet-border bg-white px-2.5 py-1.5 text-xs text-millet-ink"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label htmlFor="filter-min-avail" className="block font-semibold text-millet-ink">
              Min Stock (kg)
            </label>
            <input
              id="filter-min-avail"
              type="number"
              min="0"
              placeholder="500"
              value={filters.minAvailableKg}
              onChange={(e) => onChange({ minAvailableKg: e.target.value })}
              className="w-full rounded-lg border border-millet-border bg-white px-2.5 py-1.5 text-xs text-millet-ink"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="filter-max-moq" className="block font-semibold text-millet-ink">
              Max MOQ (kg)
            </label>
            <input
              id="filter-max-moq"
              type="number"
              min="1"
              placeholder="1000"
              value={filters.maxMoqKg}
              onChange={(e) => onChange({ maxMoqKg: e.target.value })}
              className="w-full rounded-lg border border-millet-border bg-white px-2.5 py-1.5 text-xs text-millet-ink"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="filter-season" className="block font-semibold text-millet-ink">
            Harvest Season
          </label>
          <select
            id="filter-season"
            value={filters.harvestSeason}
            onChange={(e) => onChange({ harvestSeason: e.target.value })}
            className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
          >
            <option value="">All Seasons</option>
            {Object.entries(HARVEST_SEASON_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="filter-grade" className="block font-semibold text-millet-ink">
            Approved Quality Grade
          </label>
          <select
            id="filter-grade"
            value={filters.grainGrade}
            onChange={(e) => onChange({ grainGrade: e.target.value })}
            className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
          >
            <option value="">All Grades</option>
            {Object.entries(GRAIN_GRADE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="filter-organic" className="block font-semibold text-millet-ink">
            Organic Verification
          </label>
          <select
            id="filter-organic"
            value={filters.organicVerified}
            onChange={(e) => onChange({ organicVerified: e.target.value })}
            className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
          >
            <option value="">Any Practice</option>
            <option value="true">Organic Verified Only</option>
            <option value="false">Conventional / Non-Organic</option>
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="filter-quality-cert" className="block font-semibold text-millet-ink">
            Quality Certification
          </label>
          <select
            id="filter-quality-cert"
            value={filters.qualityCertified}
            onChange={(e) => onChange({ qualityCertified: e.target.value })}
            className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
          >
            <option value="">All Listings</option>
            <option value="true">Lab Certified Only</option>
          </select>
        </div>

        <label className="flex items-center gap-2 pt-1 font-medium text-millet-ink">
          <input
            type="checkbox"
            checked={filters.inStockOnly}
            onChange={(e) => onChange({ inStockOnly: e.target.checked })}
            className="h-4 w-4 rounded border-millet-border text-millet-green"
          />
          Available Batch Stock Only
        </label>
      </CardContent>
    </Card>
  );
}
