import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import {
  addBuyerFavourite,
  createBuyerSavedSearch,
  deleteBuyerSavedSearch,
  listBuyerFavourites,
  listBuyerRecentlyViewed,
  listBuyerSavedSearches,
  removeBuyerFavourite,
} from "./buyer.service";

export async function addFavouriteController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const favourite = await addBuyerFavourite(req.user.id, req.body.cropListingId);
    return sendSuccess(res, { favourite }, "Added to favourites", 201);
  } catch (error) {
    return next(error);
  }
}

export async function listFavouritesController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const favourites = await listBuyerFavourites(req.user.id);
    return sendSuccess(res, { favourites }, "Buyer favourites fetched");
  } catch (error) {
    return next(error);
  }
}

export async function removeFavouriteController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    await removeBuyerFavourite(req.user.id, String(req.params.id));
    return sendSuccess(res, null, "Removed from favourites");
  } catch (error) {
    return next(error);
  }
}

export async function createSavedSearchController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const savedSearch = await createBuyerSavedSearch(req.user.id, req.body);
    return sendSuccess(res, { savedSearch }, "Saved search created", 201);
  } catch (error) {
    return next(error);
  }
}

export async function listSavedSearchesController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await listBuyerSavedSearches(req.user.id);
    return sendSuccess(res, result, "Saved searches and history fetched");
  } catch (error) {
    return next(error);
  }
}

export async function deleteSavedSearchController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    await deleteBuyerSavedSearch(req.user.id, String(req.params.id));
    return sendSuccess(res, null, "Saved search deleted");
  } catch (error) {
    return next(error);
  }
}

export async function listRecentlyViewedController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const recentlyViewed = await listBuyerRecentlyViewed(req.user.id);
    return sendSuccess(res, { recentlyViewed }, "Recently viewed listings fetched");
  } catch (error) {
    return next(error);
  }
}
