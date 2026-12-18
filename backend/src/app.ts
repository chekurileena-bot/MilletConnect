import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import compression from "compression";
import rateLimit from "express-rate-limit";
import { env } from "./config/env";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware";
import { requestContextMiddleware } from "./middleware/requestContext.middleware";
import {
  healthLiveController,
  healthReadyController,
} from "./modules/monitoring/monitoring.controller";
import { adminRouter } from "./modules/admin/admin.routes";
import { analyticsRouter } from "./modules/analytics/analytics.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { batchesRouter } from "./modules/batches/batches.routes";
import { buyerRouter } from "./modules/buyer/buyer.routes";
import { cropsRouter } from "./modules/crops/crops.routes";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes";
import { kycRouter } from "./modules/kyc/kyc.routes";
import { marketplaceRouter } from "./modules/marketplace/marketplace.routes";
import { milletsRouter } from "./modules/millets/millets.routes";
import { negotiationsRouter } from "./modules/negotiations/negotiations.routes";
import { quotationsRouter } from "./modules/negotiations/quotations.routes";
import { notificationsRouter } from "./modules/notifications/notifications.routes";
import { ordersRouter } from "./modules/orders/orders.routes";
import { paymentsRouter } from "./modules/payments/payments.routes";
import { webhooksRouter } from "./modules/payments/webhooks.routes";
import { refundsRouter } from "./modules/refunds/refunds.routes";
import { settlementsRouter } from "./modules/settlements/settlements.routes";
import { profilesRouter } from "./modules/profiles/profiles.routes";
import { qualityRouter } from "./modules/quality/quality.routes";
import { shipmentsRouter } from "./modules/shipments/shipments.routes";
import { traceabilityRouter } from "./modules/traceability/traceability.routes";
import { warehousesRouter } from "./modules/warehouses/warehouses.routes";

export function createApp() {
  const app = express();

  if (env.TRUST_PROXY_HOPS > 0) {
    app.set("trust proxy", env.TRUST_PROXY_HOPS);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
    })
  );
  app.use(compression());
  app.use(requestContextMiddleware);
  // Mount webhook raw-body route BEFORE express.json() so exact raw request bytes remain intact for HMAC verification
  app.use(
    "/api/v1/webhooks",
    express.raw({ type: "application/json", limit: "512kb" }),
    webhooksRouter
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  if (env.NODE_ENV !== "test") {
    app.use(
      "/api/v1/auth",
      rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 400,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  app.get("/api/v1/health/live", healthLiveController);
  app.get("/api/v1/health/ready", healthReadyController);
  app.get("/api/v1/health", (_req, res) => {
    res.status(200).json({
      success: true,
      service: "MilletConnect API",
      status: "healthy",
      appEnv: env.APP_ENV,
      timezone: env.DEFAULT_TIMEZONE,
      currency: env.DEFAULT_CURRENCY,
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/millets", milletsRouter);
  app.use("/api/v1/dashboard", dashboardRouter);
  app.use("/api/v1/profiles", profilesRouter);
  app.use("/api/v1/kyc", kycRouter);
  app.use("/api/v1/admin", adminRouter);
  app.use("/api/v1/crops", cropsRouter);
  app.use("/api/v1/batches", batchesRouter);
  app.use("/api/v1/warehouses", warehousesRouter);
  app.use("/api/v1/quality", qualityRouter);
  app.use("/api/v1/traceability", traceabilityRouter);
  app.use("/api/v1/analytics", analyticsRouter);
  app.use("/api/v1/marketplace", marketplaceRouter);
  app.use("/api/v1/buyer", buyerRouter);
  app.use("/api/v1/quotations", quotationsRouter);
  app.use("/api/v1/negotiations", negotiationsRouter);
  app.use("/api/v1/orders", ordersRouter);
  app.use("/api/v1/payments", paymentsRouter);
  app.use("/api/v1/refunds", refundsRouter);
  app.use("/api/v1/settlements", settlementsRouter);
  app.use("/api/v1/shipments", shipmentsRouter);
  app.use("/api/v1/notifications", notificationsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
