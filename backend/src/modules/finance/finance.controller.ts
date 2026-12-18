import { PaymentTransactionType } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/apiResponse";
import { AppError } from "../../utils/appError";
import {
  DatePreset,
  FinanceReportType,
  resolveISTDateRange,
} from "./finance.schema";
import {
  exportFinancialCsvReport,
  getFinancialExceptionsAndMonitoring,
  getFinancialOverview,
  getFinancialTrends,
  listFinanceEarnings,
  listFinancePayments,
  listFinanceRefunds,
  listFinanceSettlements,
  listFinanceTransactions,
} from "./finance.service";

function extractRangeFromQuery(query: Request["query"]) {
  return resolveISTDateRange({
    preset: query.preset as DatePreset | undefined,
    fromDate: query.fromDate as string | undefined,
    toDate: query.toDate as string | undefined,
  });
}

export async function getFinanceOverviewController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const range = extractRangeFromQuery(req.query);
    const overview = await getFinancialOverview(range);
    return sendSuccess(res, overview, "Financial overview fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function getFinanceTrendsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const range = extractRangeFromQuery(req.query);
    const granularity = req.query.granularity as "daily" | "monthly" | undefined;
    const trends = await getFinancialTrends(range, granularity);
    return sendSuccess(res, trends, "Financial trends fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function listFinancePaymentsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const range = extractRangeFromQuery(req.query);
    const status = req.query.status as string | undefined;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    const result = await listFinancePayments(range, status, page, limit);
    return sendSuccess(res, result, "Finance payments fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function listFinanceRefundsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const range = extractRangeFromQuery(req.query);
    const status = req.query.status as string | undefined;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    const result = await listFinanceRefunds(range, status, page, limit);
    return sendSuccess(res, result, "Finance refunds fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function listFinanceEarningsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const range = extractRangeFromQuery(req.query);
    const status = req.query.status as string | undefined;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    const result = await listFinanceEarnings(range, status, page, limit);
    return sendSuccess(res, result, "Finance farmer earnings fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function listFinanceSettlementsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const range = extractRangeFromQuery(req.query);
    const status = req.query.status as string | undefined;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    const result = await listFinanceSettlements(range, status, page, limit);
    return sendSuccess(res, result, "Finance settlements fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function listFinanceTransactionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const range = extractRangeFromQuery(req.query);
    const transactionType = req.query.transactionType as
      | PaymentTransactionType
      | undefined;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    const result = await listFinanceTransactions(range, transactionType, page, limit);
    return sendSuccess(res, result, "Finance transactions fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function getFinanceExceptionsController(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await getFinancialExceptionsAndMonitoring();
    return sendSuccess(
      res,
      result,
      "Financial exceptions and consistency checks fetched",
      200
    );
  } catch (err) {
    return next(err);
  }
}

export async function exportFinanceReportController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const range = extractRangeFromQuery(req.query);
    const reportType = req.query.reportType as FinanceReportType;
    const status = req.query.status as string | undefined;
    const limit = Number(req.query.limit ?? 500);
    const result = await exportFinancialCsvReport(
      req.user.id,
      range,
      reportType,
      status,
      limit
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${result.filename}"`
    );
    res.setHeader("X-Report-Row-Count", String(result.rowCount));
    return res.status(200).send(result.csv);
  } catch (err) {
    return next(err);
  }
}
