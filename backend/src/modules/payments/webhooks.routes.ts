import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../../config/env";
import { razorpayWebhookController } from "./webhooks.controller";

export const webhooksRouter = Router();

if (env.NODE_ENV !== "test") {
  webhooksRouter.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 240,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );
}

// Intentionally unauthenticated by JWT — secured strictly via raw-body HMAC-SHA256 verification
webhooksRouter.post("/razorpay", razorpayWebhookController);
