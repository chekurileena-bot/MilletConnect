import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  cancelOrderController,
  createOrderController,
  getOrderDetailController,
  listOrdersController,
  raiseOrderDisputeController,
  updateOrderStatusController,
} from "./orders.controller";
import { getOrderRefundsController } from "../refunds/refunds.controller";
import { orderIdParamsSchema } from "../payments/payments.schema";
import {
  cancelOrderSchema,
  createBulkOrderSchema,
  raiseDisputeSchema,
  updateOrderStatusSchema,
} from "./orders.schema";

export const ordersRouter = Router();

ordersRouter.use(authenticate);

ordersRouter.post(
  "/",
  authorize(UserRole.BUYER),
  validateRequest({ body: createBulkOrderSchema }),
  createOrderController
);

ordersRouter.get(
  "/",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  listOrdersController
);

ordersRouter.get(
  "/:id",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  getOrderDetailController
);

ordersRouter.patch(
  "/:id/status",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ body: updateOrderStatusSchema }),
  updateOrderStatusController
);

ordersRouter.post(
  "/:id/cancel",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ body: cancelOrderSchema }),
  cancelOrderController
);

ordersRouter.post(
  "/:id/dispute",
  authorize(UserRole.BUYER, UserRole.FARMER),
  validateRequest({ body: raiseDisputeSchema }),
  raiseOrderDisputeController
);

ordersRouter.get(
  "/:orderId/refunds",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ params: orderIdParamsSchema }),
  getOrderRefundsController
);
