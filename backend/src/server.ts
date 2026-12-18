import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { logger } from "./utils/logger";
import { createApp } from "./app";

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(
    `MilletConnect API running on port ${env.PORT} (NODE_ENV=${env.NODE_ENV}) | TZ=${env.DEFAULT_TIMEZONE} | Currency=${env.DEFAULT_CURRENCY}`,
    {
      meta: {
        port: env.PORT,
        appEnv: env.APP_ENV,
        razorpayMode: env.RAZORPAY_MODE,
        payoutsEnabled: env.PAYOUTS_ENABLED,
      },
    }
  );
});

async function shutdown(signal: string) {
  logger.info(`${signal} received. Shutting down gracefully...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
