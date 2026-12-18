import { Router } from "express";
import { prisma } from "../../config/prisma";
import { authenticate } from "../../middleware/auth.middleware";
import { sendSuccess } from "../../utils/apiResponse";

export const warehousesRouter = Router();

warehousesRouter.use(authenticate);

warehousesRouter.get("/", async (_req, res, next) => {
  try {
    const warehouses = await prisma.warehouse.findMany({
      where: { isActive: true },
      orderBy: [{ state: "asc" }, { name: "asc" }],
    });
    return sendSuccess(res, { warehouses }, "Warehouses fetched");
  } catch (error) {
    return next(error);
  }
});
