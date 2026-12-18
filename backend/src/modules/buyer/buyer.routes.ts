import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  addFavouriteController,
  createSavedSearchController,
  deleteSavedSearchController,
  listFavouritesController,
  listRecentlyViewedController,
  listSavedSearchesController,
  removeFavouriteController,
} from "./buyer.controller";
import { addFavouriteSchema, createSavedSearchSchema } from "./buyer.schema";

export const buyerRouter = Router();

buyerRouter.use(authenticate, authorize(UserRole.BUYER));

buyerRouter.post(
  "/favourites",
  validateRequest({ body: addFavouriteSchema }),
  addFavouriteController
);
buyerRouter.get("/favourites", listFavouritesController);
buyerRouter.delete("/favourites/:id", removeFavouriteController);

buyerRouter.post(
  "/saved-searches",
  validateRequest({ body: createSavedSearchSchema }),
  createSavedSearchController
);
buyerRouter.get("/saved-searches", listSavedSearchesController);
buyerRouter.delete("/saved-searches/:id", deleteSavedSearchController);

buyerRouter.get("/recently-viewed", listRecentlyViewedController);
