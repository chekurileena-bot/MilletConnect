import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  try {
    const migrationTable = await prisma.$queryRaw`
      SELECT to_regclass('public._prisma_migrations')::text AS tbl
    `;
    const hasMigrationsTable = Boolean(migrationTable?.[0]?.tbl);

    if (!hasMigrationsTable) {
      console.log("[render-bootstrap] Fresh database detected; applying baseline 20261213171500_init...");
      execSync(
        "npx prisma db execute --file prisma/migrations/20261213171500_init/migration.sql --schema prisma/schema.prisma",
        { stdio: "inherit" }
      );
      execSync("npx prisma migrate resolve --applied 20261213171500_init", {
        stdio: "inherit",
      });
    }

    execSync("npx prisma migrate deploy", { stdio: "inherit" });

    const userCount = await prisma.user.count();
    if (userCount === 0) {
      console.log("[render-bootstrap] Empty User table detected; running initial database seed...");
      execSync("npm run db:seed", { stdio: "inherit" });
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[render-bootstrap] Failed:", err);
  process.exit(1);
});
