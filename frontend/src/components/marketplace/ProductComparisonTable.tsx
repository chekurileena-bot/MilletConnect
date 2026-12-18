import React from "react";
import Link from "next/link";
import { GRAIN_GRADE_LABELS, HARVEST_SEASON_LABELS } from "@/lib/constants";
import { formatINR, formatISTDate, formatWeightFromKg } from "@/lib/formatters";
import type { MarketplaceListingItem } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";

export function ProductComparisonTable({
  listings,
  onRemove,
}: {
  listings: MarketplaceListingItem[];
  onRemove?: (id: string) => void;
}) {
  return (
    <Card>
      <CardHeader
        title={`Side-by-Side Millet Comparison (${listings.length}/4)`}
        description="Standardized INR pricing, kg/quintal availability, and approved lab quality parameters."
      />
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="border-b border-millet-border bg-millet-cream-deep/60">
            <tr>
              <th className="px-3 py-3 text-xs font-semibold uppercase text-millet-muted">Attribute</th>
              {listings.map((item) => (
                <th key={item.id} className="px-3 py-3 align-top">
                  <Link
                    href={`/marketplace/${item.id}`}
                    className="block text-sm font-bold text-millet-green hover:underline"
                  >
                    {item.title}
                  </Link>
                  <span className="block text-xs font-normal text-millet-muted">
                    {item.varietyName}
                  </span>
                  {onRemove && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="mt-1 px-0 text-xs text-red-600"
                      onClick={() => onRemove(item.id)}
                    >
                      Remove
                    </Button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-millet-border text-xs">
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Millet Variety</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5">
                  <Badge tone="cream">{item.milletType}</Badge>
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Price (INR / kg)</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5 font-bold tabular-nums text-millet-ink">
                  {formatINR(item.pricing.perKg)} / kg
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Price (INR / quintal)</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5 font-semibold tabular-nums text-millet-green">
                  {formatINR(item.pricing.perQuintal)} / qtl
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Available Quantity</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5 tabular-nums">
                  {formatWeightFromKg(item.availableQtyKg, "KG")} (
                  {formatWeightFromKg(item.availableQtyKg, "QUINTAL")})
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Harvest Date &amp; Season</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5">
                  {formatISTDate(item.harvestDate)} • {HARVEST_SEASON_LABELS[item.harvestSeason]}
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Supplier &amp; Location</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5">
                  <span className="block font-medium text-millet-ink">
                    {item.supplier.farmOrFpoName}
                  </span>
                  <span className="text-millet-muted">
                    {item.cultivationDistrict}, {item.cultivationState}
                  </span>
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Quality Grade</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5">
                  {item.quality.isCertified && item.quality.grade
                    ? GRAIN_GRADE_LABELS[item.quality.grade]
                    : "Pending"}
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Moisture %</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5 tabular-nums">
                  {item.quality.moisturePercent !== null ? `${item.quality.moisturePercent}%` : "—"}
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Grain Purity %</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5 tabular-nums">
                  {item.quality.grainPurityPercent !== null
                    ? `${item.quality.grainPurityPercent}%`
                    : "—"}
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Approved Certification</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5">
                  {item.quality.isCertified ? (
                    <Badge tone="green">{item.quality.labName}</Badge>
                  ) : (
                    <Badge tone="cream">Not Yet Certified</Badge>
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Organic Verified</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5">
                  {item.organicVerified ? (
                    <Badge tone="green">Yes (Verified)</Badge>
                  ) : (
                    <span>No</span>
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-semibold text-millet-ink">Batch Traceability</td>
              {listings.map((item) => (
                <td key={item.id} className="px-3 py-2.5">
                  {item.batches[0] ? (
                    <Link
                      href={`/traceability/${encodeURIComponent(item.batches[0].batchCode)}`}
                      className="font-mono font-semibold text-millet-green hover:underline"
                    >
                      {item.batches[0].batchCode}
                    </Link>
                  ) : (
                    <span>Not Allocated</span>
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
