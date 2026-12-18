import { GrainGrade, HarvestSeason, MilletType } from "@prisma/client";
import { z } from "zod";

const optionalBooleanFromQuery = z
  .enum(["true", "false"])
  .transform((v) => v === "true")
  .optional();

export const marketplaceListingsQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    milletType: z.nativeEnum(MilletType).optional(),
    state: z.string().trim().max(80).optional(),
    district: z.string().trim().max(80).optional(),
    harvestSeason: z.nativeEnum(HarvestSeason).optional(),
    grainGrade: z.nativeEnum(GrainGrade).optional(),
    minPricePerKg: z.coerce.number().min(0).max(100000).optional(),
    maxPricePerKg: z.coerce.number().min(0).max(100000).optional(),
    minAvailableKg: z.coerce.number().min(0).max(10000000).optional(),
    maxMoqKg: z.coerce.number().positive().max(10000000).optional(),
    organicVerified: optionalBooleanFromQuery,
    qualityCertified: optionalBooleanFromQuery,
    inStockOnly: optionalBooleanFromQuery,
    sort: z
      .enum(["recent", "price_asc", "price_desc", "qty_desc", "quality_desc"])
      .default("recent"),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .superRefine((data, ctx) => {
    if (
      data.minPricePerKg !== undefined &&
      data.maxPricePerKg !== undefined &&
      data.minPricePerKg > data.maxPricePerKg
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maxPricePerKg"],
        message: "maxPricePerKg must be greater than or equal to minPricePerKg",
      });
    }
  });

export const compareListingsQuerySchema = z.object({
  ids: z
    .string()
    .trim()
    .min(1, "Provide at least one listing ID to compare")
    .transform((raw) =>
      Array.from(
        new Set(
          raw
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        )
      )
    )
    .refine((arr) => arr.length >= 1 && arr.length <= 4, {
      message: "You can compare between 1 and 4 listings at a time.",
    })
    .refine((arr) => arr.every((id) => z.string().uuid().safeParse(id).success), {
      message: "All comparison IDs must be valid UUIDs.",
    }),
});

export const suppliersQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  state: z.string().trim().max(80).optional(),
  milletType: z.nativeEnum(MilletType).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export type MarketplaceListingsQuery = z.infer<typeof marketplaceListingsQuerySchema>;
export type CompareListingsQuery = z.infer<typeof compareListingsQuerySchema>;
export type SuppliersQuery = z.infer<typeof suppliersQuerySchema>;
