import { z } from "zod";

export const addFavouriteSchema = z.object({
  cropListingId: z.string().uuid("Valid crop listing ID is required"),
});

export const createSavedSearchSchema = z.object({
  name: z.string().trim().min(2, "Search name is required").max(80),
  query: z.string().trim().max(100).optional().or(z.literal("")),
  filters: z.record(z.unknown()).default({}),
});

export type AddFavouriteInput = z.infer<typeof addFavouriteSchema>;
export type CreateSavedSearchInput = z.infer<typeof createSavedSearchSchema>;
