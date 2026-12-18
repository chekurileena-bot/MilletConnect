import { Router } from "express";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  compareListingsController,
  getMarketplaceCategoriesController,
  getMarketplaceDetailController,
  getMarketplaceFeaturedController,
  getSupplierDetailController,
  listMarketplaceController,
  listSuppliersController,
  searchMarketplaceController,
} from "./marketplace.controller";
import {
  compareListingsQuerySchema,
  marketplaceListingsQuerySchema,
  suppliersQuerySchema,
} from "./marketplace.schema";

export const marketplaceRouter = Router();

marketplaceRouter.get(
  "/listings",
  validateRequest({ query: marketplaceListingsQuerySchema }),
  listMarketplaceController
);

marketplaceRouter.get(
  "/search",
  validateRequest({ query: marketplaceListingsQuerySchema }),
  searchMarketplaceController
);

marketplaceRouter.get("/featured", getMarketplaceFeaturedController);
marketplaceRouter.get("/categories", getMarketplaceCategoriesController);

marketplaceRouter.get(
  "/suppliers",
  validateRequest({ query: suppliersQuerySchema }),
  listSuppliersController
);

marketplaceRouter.get("/suppliers/:id", getSupplierDetailController);

marketplaceRouter.get(
  "/compare",
  validateRequest({ query: compareListingsQuerySchema }),
  compareListingsController
);

marketplaceRouter.get("/listings/:id", getMarketplaceDetailController);
