import { Router } from "express";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { sendSuccess } from "../../utils/apiResponse";

export const milletsRouter = Router();

milletsRouter.get("/varieties", async (_req, res, next) => {
  try {
    const varieties = await prisma.milletVariety.findMany({
      where: { isActive: true },
      orderBy: { commonName: "asc" },
    });

    return sendSuccess(
      res,
      {
        varieties,
        regional: {
          country: env.DEFAULT_COUNTRY,
          currency: env.DEFAULT_CURRENCY,
          currencySymbol: "₹",
          timezone: env.DEFAULT_TIMEZONE,
          weightUnits: [
            { code: "KG", label: "Kilogram (kg)", kgFactor: 1 },
            { code: "QUINTAL", label: "Quintal (100 kg)", kgFactor: 100 },
            { code: "TONNE", label: "Metric Tonne (1,000 kg)", kgFactor: 1000 },
          ],
        },
      },
      "Initial millet varieties fetched"
    );
  } catch (error) {
    return next(error);
  }
});
