import type { NextFunction, Request, Response } from "express";
import { UserRole } from "@prisma/client";
import { sendSuccess } from "../../utils/apiResponse";
import { verifyAccessToken } from "../../utils/jwt";
import type {
  CompareListingsQuery,
  MarketplaceListingsQuery,
  SuppliersQuery,
} from "./marketplace.schema";
import {
  compareMarketplaceListings,
  getMarketplaceCategories,
  getMarketplaceFeatured,
  getMarketplaceListingDetail,
  getPublicSupplierProfile,
  listVerifiedSuppliers,
  searchMarketplaceListings,
} from "./marketplace.service";

function extractOptionalBuyerId(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return undefined;
  try {
    const payload = verifyAccessToken(authHeader.slice("Bearer ".length).trim());
    return payload.role === UserRole.BUYER ? payload.sub : undefined;
  } catch {
    return undefined;
  }
}

export async function listMarketplaceController(req: Request, res: Response, next: NextFunction) {
  try {
    const buyerId = extractOptionalBuyerId(req);
    const result = await searchMarketplaceListings(
      req.query as unknown as MarketplaceListingsQuery,
      buyerId,
      false
    );
    return sendSuccess(res, result, "Marketplace listings fetched");
  } catch (error) {
    return next(error);
  }
}

export async function searchMarketplaceController(req: Request, res: Response, next: NextFunction) {
  try {
    const buyerId = extractOptionalBuyerId(req);
    const result = await searchMarketplaceListings(
      req.query as unknown as MarketplaceListingsQuery,
      buyerId,
      true
    );
    return sendSuccess(res, result, "Marketplace search completed");
  } catch (error) {
    return next(error);
  }
}

export async function getMarketplaceDetailController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const buyerId = extractOptionalBuyerId(req);
    const listing = await getMarketplaceListingDetail(String(req.params.id), buyerId);
    return sendSuccess(res, { listing }, "Marketplace listing fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getMarketplaceCategoriesController(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const categories = await getMarketplaceCategories();
    return sendSuccess(res, { categories }, "Marketplace categories fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getMarketplaceFeaturedController(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const featured = await getMarketplaceFeatured();
    return sendSuccess(res, featured, "Featured marketplace data fetched");
  } catch (error) {
    return next(error);
  }
}

export async function listSuppliersController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await listVerifiedSuppliers(req.query as unknown as SuppliersQuery);
    return sendSuccess(res, result, "Verified suppliers fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getSupplierDetailController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const detail = await getPublicSupplierProfile(String(req.params.id));
    return sendSuccess(res, detail, "Public supplier profile fetched");
  } catch (error) {
    return next(error);
  }
}

export async function compareListingsController(req: Request, res: Response, next: NextFunction) {
  try {
    const query = req.query as unknown as CompareListingsQuery;
    const listings = await compareMarketplaceListings(query.ids);
    return sendSuccess(res, { listings }, "Listing comparison fetched");
  } catch (error) {
    return next(error);
  }
}
