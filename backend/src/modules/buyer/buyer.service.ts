import { CropListingStatus, Prisma, VerificationStatus } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { getMarketplaceListingDetail } from "../marketplace/marketplace.service";
import type { CreateSavedSearchInput } from "./buyer.schema";

async function requireBuyerProfileId(userId: string): Promise<string> {
  const buyerProfile = await prisma.buyerProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!buyerProfile) {
    throw new AppError("Buyer profile not found", 404, "BUYER_PROFILE_NOT_FOUND");
  }
  return buyerProfile.id;
}

export async function addBuyerFavourite(userId: string, cropListingId: string) {
  const buyerProfileId = await requireBuyerProfileId(userId);

  const listing = await prisma.cropListing.findFirst({
    where: {
      id: cropListingId,
      status: CropListingStatus.ACTIVE,
      archivedAt: null,
      farmerProfile: { is: { verificationStatus: VerificationStatus.VERIFIED } },
    },
    select: { id: true },
  });

  if (!listing) {
    throw new AppError("Active marketplace listing not found", 404, "LISTING_NOT_FOUND");
  }

  const favourite = await prisma.buyerFavourite.upsert({
    where: {
      buyerProfileId_cropListingId: { buyerProfileId, cropListingId },
    },
    update: {},
    create: { buyerProfileId, cropListingId },
  });

  return favourite;
}

export async function listBuyerFavourites(userId: string) {
  const buyerProfileId = await requireBuyerProfileId(userId);

  const favs = await prisma.buyerFavourite.findMany({
    where: { buyerProfileId },
    include: {
      cropListing: {
        select: {
          id: true,
          title: true,
          milletType: true,
          varietyName: true,
          pricePerKgInr: true,
          weightUnit: true,
          cultivationState: true,
          cultivationDistrict: true,
          organicVerified: true,
          status: true,
          archivedAt: true,
          farmerProfile: {
            select: {
              id: true,
              farmOrFpoName: true,
              isFpo: true,
              verificationStatus: true,
            },
          },
          batches: {
            where: { status: { in: ["AVAILABLE", "LOW_STOCK"] }, availableQtyKg: { gt: 0 } },
            select: {
              availableQtyKg: true,
              certifications: {
                where: { status: "APPROVED" },
                select: { grainGrade: true },
                take: 1,
              },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return favs
    .filter(
      (f) =>
        f.cropListing.status === CropListingStatus.ACTIVE &&
        !f.cropListing.archivedAt &&
        f.cropListing.farmerProfile.verificationStatus === VerificationStatus.VERIFIED
    )
    .map((f) => {
      const availableQtyKg = Number(
        f.cropListing.batches.reduce((sum, b) => sum + Number(b.availableQtyKg), 0).toFixed(2)
      );
      const pricePerKg = Number(f.cropListing.pricePerKgInr);
      const approvedGrade =
        f.cropListing.batches.flatMap((b) => b.certifications)[0]?.grainGrade ?? null;

      return {
        favouriteId: f.id,
        cropListingId: f.cropListingId,
        createdAt: f.createdAt,
        listing: {
          id: f.cropListing.id,
          title: f.cropListing.title,
          milletType: f.cropListing.milletType,
          varietyName: f.cropListing.varietyName,
          availableQtyKg,
          organicVerified: f.cropListing.organicVerified,
          approvedGrade,
          cultivationState: f.cropListing.cultivationState,
          cultivationDistrict: f.cropListing.cultivationDistrict,
          pricing: {
            currency: "INR",
            perKg: pricePerKg,
            perQuintal: Number((pricePerKg * 100).toFixed(2)),
            perTonne: Number((pricePerKg * 1000).toFixed(2)),
          },
          supplier: f.cropListing.farmerProfile,
        },
      };
    });
}

export async function removeBuyerFavourite(userId: string, idOrListingId: string) {
  const buyerProfileId = await requireBuyerProfileId(userId);

  const fav = await prisma.buyerFavourite.findFirst({
    where: {
      OR: [{ id: idOrListingId }, { cropListingId: idOrListingId }],
    },
  });

  if (!fav) {
    throw new AppError("Favourite record not found", 404, "FAVOURITE_NOT_FOUND");
  }

  if (fav.buyerProfileId !== buyerProfileId) {
    throw new AppError("You cannot modify another buyer's favourites", 403, "FORBIDDEN");
  }

  await prisma.buyerFavourite.delete({ where: { id: fav.id } });
}

export async function createBuyerSavedSearch(userId: string, input: CreateSavedSearchInput) {
  const buyerProfileId = await requireBuyerProfileId(userId);

  return prisma.buyerSavedSearch.create({
    data: {
      buyerProfileId,
      name: input.name,
      query: input.query || null,
      filters: input.filters as Prisma.InputJsonValue,
    },
  });
}

export async function listBuyerSavedSearches(userId: string) {
  const buyerProfileId = await requireBuyerProfileId(userId);

  const [savedSearches, searchHistory] = await Promise.all([
    prisma.buyerSavedSearch.findMany({
      where: { buyerProfileId },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.buyerSearchHistory.findMany({
      where: { buyerProfileId },
      orderBy: { searchedAt: "desc" },
      take: 15,
    }),
  ]);

  return { savedSearches, searchHistory };
}

export async function deleteBuyerSavedSearch(userId: string, searchId: string) {
  const buyerProfileId = await requireBuyerProfileId(userId);

  const existing = await prisma.buyerSavedSearch.findUnique({
    where: { id: searchId },
  });

  if (!existing) {
    throw new AppError("Saved search not found", 404, "SAVED_SEARCH_NOT_FOUND");
  }

  if (existing.buyerProfileId !== buyerProfileId) {
    throw new AppError("You cannot delete another buyer's saved search", 403, "FORBIDDEN");
  }

  await prisma.buyerSavedSearch.delete({ where: { id: existing.id } });
}

export async function listBuyerRecentlyViewed(userId: string) {
  const buyerProfileId = await requireBuyerProfileId(userId);

  const rows = await prisma.buyerRecentlyViewed.findMany({
    where: { buyerProfileId },
    orderBy: { viewedAt: "desc" },
    take: 8,
    select: { cropListingId: true, viewedAt: true },
  });

  const listings = await Promise.all(
    rows.map(async (r) => {
      try {
        const detail = await getMarketplaceListingDetail(r.cropListingId);
        return { viewedAt: r.viewedAt, listing: detail };
      } catch {
        return null;
      }
    })
  );

  return listings.filter((item): item is NonNullable<typeof item> => item !== null);
}
