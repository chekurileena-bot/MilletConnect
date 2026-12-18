import { UserRole } from "@prisma/client";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../../config/env";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  getOrderPaymentsController,
  getPaymentDetailController,
  getReconciliationOverviewController,
  initiateOrderPaymentController,
  listPaymentsController,
  recordCheckoutFailureController,
  retryFailedWebhooksController,
  runPaymentReconciliationController,
  verifyCheckoutPaymentController,
} from "./payments.controller";
import { createRefundRequestController } from "../refunds/refunds.controller";
import { createRefundRequestBodySchema } from "../refunds/refunds.schema";
import {
  initiatePaymentBodySchema,
  listPaymentsQuerySchema,
  orderIdParamsSchema,
  paymentIdParamsSchema,
  reconciliationBatchBodySchema,
  recordCheckoutFailureBodySchema,
  retryWebhooksBodySchema,
  verifyCheckoutBodySchema,
} from "./payments.schema";

export const paymentsRouter = Router();

paymentsRouter.use(authenticate);

if (env.NODE_ENV !== "test") {
  paymentsRouter.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 120,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );
}

paymentsRouter.post(
  "/orders/:orderId/initiate",
  authorize(UserRole.BUYER),
  validateRequest({ params: orderIdParamsSchema, body: initiatePaymentBodySchema }),
  initiateOrderPaymentController
);

paymentsRouter.post(
  "/verify-checkout",
  authorize(UserRole.BUYER),
  validateRequest({ body: verifyCheckoutBodySchema }),
  verifyCheckoutPaymentController
);

paymentsRouter.post(
  "/checkout-failure",
  authorize(UserRole.BUYER),
  validateRequest({ body: recordCheckoutFailureBodySchema }),
  recordCheckoutFailureController
);

paymentsRouter.get(
  "/orders/:orderId",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ params: orderIdParamsSchema }),
  getOrderPaymentsController
);

paymentsRouter.get(
  "/",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ query: listPaymentsQuerySchema }),
  listPaymentsController
);

paymentsRouter.get(
  "/reconciliation/overview",
  authorize(UserRole.ADMIN),
  getReconciliationOverviewController
);

paymentsRouter.post(
  "/reconciliation/run",
  authorize(UserRole.ADMIN),
  validateRequest({ body: reconciliationBatchBodySchema }),
  runPaymentReconciliationController
);

paymentsRouter.post(
  "/reconciliation/webhooks/retry",
  authorize(UserRole.ADMIN),
  validateRequest({ body: retryWebhooksBodySchema }),
  retryFailedWebhooksController
);

paymentsRouter.post(
  "/:paymentId/refunds",
  authorize(UserRole.BUYER),
  validateRequest({ params: paymentIdParamsSchema, body: createRefundRequestBodySchema }),
  createRefundRequestController
);

paymentsRouter.get(
  "/:paymentId",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ params: paymentIdParamsSchema }),
  getPaymentDetailController
);
