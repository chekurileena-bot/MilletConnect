import {
  BatchStatus,
  CropListingStatus,
  GrainGrade,
  Prisma,
  QualityCertificationStatus,
  VerificationStatus,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { buildTraceabilityUrl } from "../batches/batches.service";
import type { MarketplaceListingsQuery, SuppliersQuery } from "./marketplace.schema";

const GRADE_RANK: Record<GrainGrade, number> = {
  EXPORT_GRADE: 4,
  GRADE_A: 3,
  GRADE_B: 2,
  STANDARD: 1,
};

// Public marketplace listing projection — strictly excludes PII, KYC docs, and reserved/sold stock.
const publicListingInclude = {
  farmerProfile: {
    select: {
      id: true,
      farmOrFpoName: true,
      isFpo: true,
      district: true,
      state: true,
      verificationStatus: true,
    },
  },
  batches: {
    where: {
      status: { in: [BatchStatus.AVAILABLE, BatchStatus.LOW_STOCK] },
      availableQtyKg: { gt: 0 },
    },
    select: {
      id: true,
      batchCode: true,
      availableQtyKg: true,
      status: true,
      warehouse: {
        select: {
          code: true,
          name: true,
          district: true,
          state: true,
        },
      },
      certifications: {
        where: { status: QualityCertificationStatus.APPROVED },
        select: {
          id: true,
          moisturePercent: true,
          grainPurityPercent: true,
          foreignMatterPercent: true,
          grainGrade: true,
          inspectionDate: true,
          labName: true,
          certificationRef: true,
          isOrganicCert: true,
          reviewedAt: true,
        },
        orderBy: { reviewedAt: "desc" as const },
      },
    },
    orderBy: { createdAt: "desc" as const },
  },
} satisfies Prisma.CropListingInclude;

type RawPublicListing = Prisma.CropListingGetPayload<{ include: typeof publicListingInclude }>;

function serializeMarketplaceListing(item: RawPublicListing) {
  const availableQtyKg = Number(
    item.batches.reduce((sum, b) => sum + Number(b.availableQtyKg), 0).toFixed(3)
  );

  const approvedCerts = item.batches.flatMap((b) => b.certifications);
  const bestCert = approvedCerts.reduce<(typeof approvedCerts)[number] | null>((best, curr) => {
    if (!best) return curr;
    return GRADE_RANK[curr.grainGrade] > GRADE_RANK[best.grainGrade] ? curr : best;
  }, null);

  const pricePerKg = Number(item.pricePerKgInr);

  return {
    id: item.id,
    title: item.title,
    description: item.description,
    milletType: item.milletType,
    varietyName: item.varietyName,
    listedQuantity: Number(item.quantity),
    weightUnit: item.weightUnit,
    availableQtyKg,
    minOrderQtyKg: item.minOrderQtyKg ? Number(item.minOrderQtyKg) : null,
    pricing: {
      currency: "INR",
      perKg: pricePerKg,
      perQuintal: Number((pricePerKg * 100).toFixed(2)),
      perTonne: Number((pricePerKg * 1000).toFixed(2)),
    },
    harvestDate: item.harvestDate,
    harvestSeason: item.harvestSeason,
    cultivationState: item.cultivationState,
    cultivationDistrict: item.cultivationDistrict,
    cultivationPractice: item.cultivationPractice,
    organicVerified: item.organicVerified,
    imageUrls: item.imageUrls,
    createdAt: item.createdAt,
    supplier: {
      id: item.farmerProfile.id,
      farmOrFpoName: item.farmerProfile.farmOrFpoName,
      isFpo: item.farmerProfile.isFpo,
      district: item.farmerProfile.district,
      state: item.farmerProfile.state,
      verificationStatus: item.farmerProfile.verificationStatus,
    },
    quality: bestCert
      ? {
          isCertified: true,
          grade: bestCert.grainGrade,
          moisturePercent: Number(bestCert.moisturePercent),
          grainPurityPercent: Number(bestCert.grainPurityPercent),
          foreignMatterPercent: Number(bestCert.foreignMatterPercent),
          labName: bestCert.labName,
          certificationRef: bestCert.certificationRef,
          inspectionDate: bestCert.inspectionDate,
          isOrganicCert: bestCert.isOrganicCert,
        }
      : {
          isCertified: false,
          grade: null,
          moisturePercent: null,
          grainPurityPercent: null,
          foreignMatterPercent: null,
          labName: null,
          certificationRef: null,
          inspectionDate: null,
          isOrganicCert: false,
        },
    batches: item.batches.map((b) => ({
      id: b.id,
      batchCode: b.batchCode,
      availableQtyKg: Number(b.availableQtyKg),
      status: b.status,
      warehouse: b.warehouse,
      traceabilityUrl: buildTraceabilityUrl(b.batchCode),
    })),
  };
}

function buildActiveVerifiedWhere(query: MarketplaceListingsQuery): Prisma.CropListingWhereInput {
  const andConditions: Prisma.CropListingWhereInput[] = [
    { status: CropListingStatus.ACTIVE },
    { archivedAt: null },
    {
      farmerProfile: {
        is: { verificationStatus: VerificationStatus.VERIFIED },
      },
    },
  ];

  if (query.milletType) {
    andConditions.push({ milletType: query.milletType });
  }
  if (query.state) {
    andConditions.push({
      cultivationState: { equals: query.state, mode: "insensitive" },
    });
  }
  if (query.district) {
    andConditions.push({
      cultivationDistrict: { contains: query.district, mode: "insensitive" },
    });
  }
  if (query.harvestSeason) {
    andConditions.push({ harvestSeason: query.harvestSeason });
  }
  if (query.organicVerified !== undefined) {
    andConditions.push({ organicVerified: query.organicVerified });
  }
  if (query.minPricePerKg !== undefined) {
    andConditions.push({ pricePerKgInr: { gte: query.minPricePerKg } });
  }
  if (query.maxPricePerKg !== undefined) {
    andConditions.push({ pricePerKgInr: { lte: query.maxPricePerKg } });
  }
  if (query.maxMoqKg !== undefined) {
    andConditions.push({
      OR: [{ minOrderQtyKg: null }, { minOrderQtyKg: { lte: query.maxMoqKg } }],
    });
  }

  if (query.grainGrade) {
    andConditions.push({
      batches: {
        some: {
          status: { in: [BatchStatus.AVAILABLE, BatchStatus.LOW_STOCK] },
          availableQtyKg: { gt: 0 },
          certifications: {
            some: {
              status: QualityCertificationStatus.APPROVED,
              grainGrade: query.grainGrade,
            },
          },
        },
      },
    });
  }

  if (query.qualityCertified === true) {
    andConditions.push({
      batches: {
        some: {
          certifications: {
            some: { status: QualityCertificationStatus.APPROVED },
          },
        },
      },
    });
  } else if (query.qualityCertified === false) {
    andConditions.push({
      batches: {
        none: {
          certifications: {
            some: { status: QualityCertificationStatus.APPROVED },
          },
        },
      },
    });
  }

  if (query.inStockOnly) {
    andConditions.push({
      batches: {
        some: {
          status: { in: [BatchStatus.AVAILABLE, BatchStatus.LOW_STOCK] },
          availableQtyKg: { gt: 0 },
        },
      },
    });
  }

  if (query.q) {
    const term = query.q;
    const upper = term.toUpperCase();
    const matchedMillet = (
      ["RAGI", "JOWAR", "BAJRA", "FOXTAIL", "LITTLE", "KODO"] as const
    ).find((m) => m === upper || m.includes(upper));
    const matchedGrade = (
      ["EXPORT_GRADE", "GRADE_A", "GRADE_B", "STANDARD"] as const
    ).find((g) => g === upper || g.replace("_", " ").includes(upper));

    andConditions.push({
      OR: [
        { title: { contains: term, mode: "insensitive" } },
        { varietyName: { contains: term, mode: "insensitive" } },
        { cultivationDistrict: { contains: term, mode: "insensitive" } },
        { cultivationState: { contains: term, mode: "insensitive" } },
        { farmerProfile: { is: { farmOrFpoName: { contains: term, mode: "insensitive" } } } },
        { batches: { some: { batchCode: { contains: term, mode: "insensitive" } } } },
        ...(matchedMillet ? [{ milletType: matchedMillet }] : []),
        ...(matchedGrade
          ? [
              {
                batches: {
                  some: {
                    certifications: {
                      some: {
                        status: QualityCertificationStatus.APPROVED,
                        grainGrade: matchedGrade,
                      },
                    },
                  },
                },
              },
            ]
          : []),
      ],
    });
  }

  return { AND: andConditions };
}

export async function searchMarketplaceListings(
  query: MarketplaceListingsQuery,
  buyerUserId?: string,
  recordHistory = false
) {
  const where = buildActiveVerifiedWhere(query);

  // Use DB-level sorting/pagination directly for price & recency when no computed minAvailableKg/qty/quality sort is needed
  const needsComputedSort =
    query.sort === "qty_desc" ||
    query.sort === "quality_desc" ||
    query.minAvailableKg !== undefined;

  let items: ReturnType<typeof serializeMarketplaceListing>[] = [];
  let totalCount = 0;

  if (!needsComputedSort) {
    const orderBy: Prisma.CropListingOrderByWithRelationInput =
      query.sort === "price_asc"
        ? { pricePerKgInr: "asc" }
        : query.sort === "price_desc"
          ? { pricePerKgInr: "desc" }
          : { createdAt: "desc" };

    const [rows, count] = await Promise.all([
      prisma.cropListing.findMany({
        where,
        include: publicListingInclude,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.cropListing.count({ where }),
    ]);

    items = rows.map(serializeMarketplaceListing);
    totalCount = count;
  } else {
    const rows = await prisma.cropListing.findMany({
      where,
      include: publicListingInclude,
      orderBy: { createdAt: "desc" },
    });

    let serialized = rows.map(serializeMarketplaceListing);
    if (query.minAvailableKg !== undefined) {
      serialized = serialized.filter((l) => l.availableQtyKg >= query.minAvailableKg!);
    }

    if (query.sort === "qty_desc") {
      serialized.sort((a, b) => b.availableQtyKg - a.availableQtyKg);
    } else if (query.sort === "quality_desc") {
      serialized.sort((a, b) => {
        const rankA = a.quality.grade ? GRADE_RANK[a.quality.grade] : 0;
        const rankB = b.quality.grade ? GRADE_RANK[b.quality.grade] : 0;
        if (rankB !== rankA) return rankB - rankA;
        return b.availableQtyKg - a.availableQtyKg;
      });
    } else if (query.sort === "price_asc") {
      serialized.sort((a, b) => a.pricing.perKg - b.pricing.perKg);
    } else if (query.sort === "price_desc") {
      serialized.sort((a, b) => b.pricing.perKg - a.pricing.perKg);
    }

    totalCount = serialized.length;
    const start = (query.page - 1) * query.limit;
    items = serialized.slice(start, start + query.limit);
  }

  if (recordHistory && buyerUserId && (query.q || query.milletType || query.state)) {
    const buyerProfile = await prisma.buyerProfile.findUnique({
      where: { userId: buyerUserId },
      select: { id: true },
    });
    if (buyerProfile) {
      await prisma.buyerSearchHistory.create({
        data: {
          buyerProfileId: buyerProfile.id,
          query: query.q || null,
          filters: {
            milletType: query.milletType ?? null,
            state: query.state ?? null,
            harvestSeason: query.harvestSeason ?? null,
            grainGrade: query.grainGrade ?? null,
            organicVerified: query.organicVerified ?? null,
            qualityCertified: query.qualityCertified ?? null,
            sort: query.sort,
          },
          resultCount: totalCount,
        },
      });
    }
  }

  return {
    listings: items,
    pagination: {
      page: query.page,
      limit: query.limit,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / query.limit)),
    },
  };
}

export async function getMarketplaceListingDetail(listingId: string, buyerUserId?: string) {
  const listing = await prisma.cropListing.findFirst({
    where: {
      id: listingId,
      status: CropListingStatus.ACTIVE,
      archivedAt: null,
      farmerProfile: { is: { verificationStatus: VerificationStatus.VERIFIED } },
    },
    include: publicListingInclude,
  });

  if (!listing) {
    throw new AppError("Marketplace listing not found or unavailable", 404, "LISTING_NOT_FOUND");
  }

  if (buyerUserId) {
    const buyerProfile = await prisma.buyerProfile.findUnique({
      where: { userId: buyerUserId },
      select: { id: true },
    });
    if (buyerProfile) {
      await prisma.buyerRecentlyViewed.upsert({
        where: {
          buyerProfileId_cropListingId: {
            buyerProfileId: buyerProfile.id,
            cropListingId: listing.id,
          },
        },
        update: { viewedAt: new Date() },
        create: {
          buyerProfileId: buyerProfile.id,
          cropListingId: listing.id,
        },
      });
    }
  }

  return serializeMarketplaceListing(listing);
}

export async function getMarketplaceCategories() {
  const [varieties, activeListings] = await Promise.all([
    prisma.milletVariety.findMany({
      where: { isActive: true },
      orderBy: { commonName: "asc" },
    }),
    prisma.cropListing.findMany({
      where: {
        status: CropListingStatus.ACTIVE,
        archivedAt: null,
        farmerProfile: { is: { verificationStatus: VerificationStatus.VERIFIED } },
      },
      select: {
        milletType: true,
        pricePerKgInr: true,
        batches: {
          where: { status: { in: [BatchStatus.AVAILABLE, BatchStatus.LOW_STOCK] }, availableQtyKg: { gt: 0 } },
          select: { availableQtyKg: true },
        },
      },
    }),
  ]);

  return varieties.map((v) => {
    const matching = activeListings.filter((l) => l.milletType === v.code);
    const availableQtyKg = Number(
      matching
        .reduce(
          (sum, l) => sum + l.batches.reduce((bs, b) => bs + Number(b.availableQtyKg), 0),
          0
        )
        .toFixed(2)
    );
    const minPricePerKgInr =
      matching.length > 0
        ? Math.min(...matching.map((l) => Number(l.pricePerKgInr)))
        : null;

    return {
      ...v,
      activeListingCount: matching.length,
      availableQtyKg,
      minPricePerKgInr,
    };
  });
}

export async function getMarketplaceFeatured() {
  const baseWhere: Prisma.CropListingWhereInput = {
    status: CropListingStatus.ACTIVE,
    archivedAt: null,
    farmerProfile: { is: { verificationStatus: VerificationStatus.VERIFIED } },
  };

  const [categories, recentRows, certifiedRows, suppliers] = await Promise.all([
    getMarketplaceCategories(),
    prisma.cropListing.findMany({
      where: baseWhere,
      include: publicListingInclude,
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.cropListing.findMany({
      where: {
        ...baseWhere,
        batches: {
          some: {
            status: { in: [BatchStatus.AVAILABLE, BatchStatus.LOW_STOCK] },
            availableQtyKg: { gt: 0 },
            certifications: { some: { status: QualityCertificationStatus.APPROVED } },
          },
        },
      },
      include: publicListingInclude,
      orderBy: { updatedAt: "desc" },
      take: 6,
    }),
    prisma.farmerProfile.findMany({
      where: { verificationStatus: VerificationStatus.VERIFIED },
      select: {
        id: true,
        farmOrFpoName: true,
        isFpo: true,
        district: true,
        state: true,
        primaryMillets: true,
        verificationStatus: true,
        _count: {
          select: {
            cropListings: { where: { status: CropListingStatus.ACTIVE, archivedAt: null } },
          },
        },
      },
      orderBy: { verifiedAt: "desc" },
      take: 6,
    }),
  ]);

  const recentListings = recentRows.map(serializeMarketplaceListing);
  const certifiedListings = certifiedRows.map(serializeMarketplaceListing);
  const featuredBatches = certifiedListings.flatMap((l) =>
    l.batches.slice(0, 1).map((b) => ({
      ...b,
      listingId: l.id,
      title: l.title,
      milletType: l.milletType,
      varietyName: l.varietyName,
      supplierName: l.supplier.farmOrFpoName,
      grade: l.quality.grade,
    }))
  );

  return {
    categories,
    recentListings,
    certifiedListings,
    featuredSuppliers: suppliers.map((s) => ({
      id: s.id,
      farmOrFpoName: s.farmOrFpoName,
      isFpo: s.isFpo,
      district: s.district,
      state: s.state,
      primaryMillets: s.primaryMillets,
      verificationStatus: s.verificationStatus,
      activeListingCount: s._count.cropListings,
    })),
    featuredBatches: featuredBatches.slice(0, 6),
  };
}

export async function listVerifiedSuppliers(query: SuppliersQuery) {
  const where: Prisma.FarmerProfileWhereInput = {
    verificationStatus: VerificationStatus.VERIFIED,
    ...(query.state ? { state: { equals: query.state, mode: "insensitive" } } : {}),
    ...(query.milletType ? { primaryMillets: { has: query.milletType } } : {}),
    ...(query.q
      ? {
          OR: [
            { farmOrFpoName: { contains: query.q, mode: "insensitive" } },
            { district: { contains: query.q, mode: "insensitive" } },
            { state: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [rows, totalCount] = await Promise.all([
    prisma.farmerProfile.findMany({
      where,
      select: {
        id: true,
        farmOrFpoName: true,
        isFpo: true,
        district: true,
        state: true,
        primaryMillets: true,
        verificationStatus: true,
        farmingExperienceYears: true,
        _count: {
          select: {
            cropListings: { where: { status: CropListingStatus.ACTIVE, archivedAt: null } },
          },
        },
      },
      orderBy: { verifiedAt: "desc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.farmerProfile.count({ where }),
  ]);

  return {
    suppliers: rows.map((s) => ({
      id: s.id,
      farmOrFpoName: s.farmOrFpoName,
      isFpo: s.isFpo,
      district: s.district,
      state: s.state,
      primaryMillets: s.primaryMillets,
      verificationStatus: s.verificationStatus,
      farmingExperienceYears: s.farmingExperienceYears,
      activeListingCount: s._count.cropListings,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / query.limit)),
    },
  };
}

export async function getPublicSupplierProfile(supplierId: string) {
  const supplier = await prisma.farmerProfile.findFirst({
    where: {
      id: supplierId,
      verificationStatus: VerificationStatus.VERIFIED,
    },
    select: {
      id: true,
      farmOrFpoName: true,
      isFpo: true,
      district: true,
      state: true,
      primaryMillets: true,
      verificationStatus: true,
      farmingExperienceYears: true,
      landAreaAcres: true,
      verifiedAt: true,
      cropListings: {
        where: { status: CropListingStatus.ACTIVE, archivedAt: null },
        include: publicListingInclude,
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!supplier) {
    throw new AppError("Verified supplier profile not found", 404, "SUPPLIER_NOT_FOUND");
  }

  const activeListings = supplier.cropListings.map(serializeMarketplaceListing);
  const publicBatches = activeListings.flatMap((l) =>
    l.batches.map((b) => ({
      ...b,
      listingTitle: l.title,
      milletType: l.milletType,
      varietyName: l.varietyName,
    }))
  );
  const approvedCertifications = supplier.cropListings.flatMap((l) =>
    l.batches.flatMap((b) =>
      b.certifications.map((c) => ({
        ...c,
        batchCode: b.batchCode,
        milletType: l.milletType,
        varietyName: l.varietyName,
      }))
    )
  );

  return {
    supplier: {
      id: supplier.id,
      farmOrFpoName: supplier.farmOrFpoName,
      isFpo: supplier.isFpo,
      district: supplier.district,
      state: supplier.state,
      primaryMillets: supplier.primaryMillets,
      verificationStatus: supplier.verificationStatus,
      farmingExperienceYears: supplier.farmingExperienceYears,
      landAreaAcres: supplier.landAreaAcres ? Number(supplier.landAreaAcres) : null,
      verifiedAt: supplier.verifiedAt,
    },
    activeListings,
    publicBatches,
    approvedCertifications,
  };
}

export async function compareMarketplaceListings(ids: string[]) {
  const rows = await prisma.cropListing.findMany({
    where: {
      id: { in: ids },
      status: CropListingStatus.ACTIVE,
      archivedAt: null,
      farmerProfile: { is: { verificationStatus: VerificationStatus.VERIFIED } },
    },
    include: publicListingInclude,
  });

  const serializedMap = new Map(rows.map((r) => [r.id, serializeMarketplaceListing(r)]));
  const ordered = ids
    .map((id) => serializedMap.get(id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  return ordered;
}
