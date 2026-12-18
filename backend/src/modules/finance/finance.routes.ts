import { UserRole } from "@prisma/client";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../../config/env";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  exportFinanceReportController,
  getFinanceExceptionsController,
  getFinanceOverviewController,
  getFinanceTrendsController,
  listFinanceEarningsController,
  listFinancePaymentsController,
  listFinanceRefundsController,
  listFinanceSettlementsController,
  listFinanceTransactionsController,
} from "./finance.controller";
import {
  dateRangeFilterSchema,
  exportReportQuerySchema,
  paginatedFinanceQuerySchema,
  transactionsQuerySchema,
  trendsQuerySchema,
} from "./finance.schema";

export const financeRouter = Router();

financeRouter.use(authenticate, authorize(UserRole.ADMIN));

if (env.NODE_ENV !== "test") {
  financeRouter.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 180,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );
}

financeRouter.get(
  "/overview",
  validateRequest({ query: dateRangeFilterSchema }),
  getFinanceOverviewController
);

financeRouter.get(
  "/trends",
  validateRequest({ query: trendsQuerySchema }),
  getFinanceTrendsController
);

financeRouter.get(
  "/payments",
  validateRequest({ query: paginatedFinanceQuerySchema }),
  listFinancePaymentsController
);

financeRouter.get(
  "/refunds",
  validateRequest({ query: paginatedFinanceQuerySchema }),
  listFinanceRefundsController
);

financeRouter.get(
  "/earnings",
  validateRequest({ query: paginatedFinanceQuerySchema }),
  listFinanceEarningsController
);

financeRouter.get(
  "/settlements",
  validateRequest({ query: paginatedFinanceQuerySchema }),
  listFinanceSettlementsController
);

financeRouter.get(
  "/transactions",
  validateRequest({ query: transactionsQuerySchema }),
  listFinanceTransactionsController
);

financeRouter.get("/exceptions", getFinanceExceptionsController);

financeRouter.get(
  "/reports",
  validateRequest({ query: exportReportQuerySchema }),
  exportFinanceReportController
);
