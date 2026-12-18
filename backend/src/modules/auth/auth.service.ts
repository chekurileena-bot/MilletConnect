import { Prisma, UserRole } from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import {
  hashToken,
  parseDurationToMs,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "../../utils/jwt";
import { hashPassword, verifyPassword } from "../../utils/password";
import type { LoginInput, RegisterInput } from "./auth.schema";

const userProfileSelect = {
  id: true,
  email: true,
  phone: true,
  fullName: true,
  role: true,
  isActive: true,
  country: true,
  currency: true,
  timezone: true,
  preferredWeightUnit: true,
  createdAt: true,
  farmerProfile: true,
  buyerProfile: true,
  logisticsProfile: true,
} satisfies Prisma.UserSelect;

export type SafeUserWithProfile = Prisma.UserGetPayload<{ select: typeof userProfileSelect }>;

export interface AuthResult {
  user: SafeUserWithProfile;
  accessToken: string;
  refreshToken: string;
}

async function issueTokenPair(user: { id: string; email: string; role: UserRole }) {
  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
  });

  const { token: refreshToken } = signRefreshToken(user.id);
  const refreshExpiresMs = parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN);

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + refreshExpiresMs),
    },
  });

  return { accessToken, refreshToken };
}

export async function registerUser(input: RegisterInput): Promise<AuthResult> {
  const existingEmail = await prisma.user.findUnique({ where: { email: input.email } });
  if (existingEmail) {
    throw new AppError("An account with this email already exists", 409, "EMAIL_EXISTS");
  }

  if (input.phone) {
    const existingPhone = await prisma.user.findUnique({ where: { phone: input.phone } });
    if (existingPhone) {
      throw new AppError("An account with this phone number already exists", 409, "PHONE_EXISTS");
    }
  }

  const passwordHash = await hashPassword(input.password);

  const user = await prisma.$transaction(async (tx) => {
    const baseData: Prisma.UserCreateInput = {
      email: input.email,
      phone: input.phone || null,
      passwordHash,
      fullName: input.fullName,
      role: input.role,
      country: env.DEFAULT_COUNTRY,
      currency: env.DEFAULT_CURRENCY,
      timezone: env.DEFAULT_TIMEZONE,
      preferredWeightUnit: input.preferredWeightUnit,
    };

    if (input.role === UserRole.FARMER) {
      baseData.farmerProfile = {
        create: {
          farmOrFpoName: input.farmOrFpoName,
          isFpo: input.isFpo,
          state: input.state,
          district: input.district,
          village: input.village || null,
          landAreaAcres: input.landAreaAcres ?? null,
          primaryMillets: input.primaryMillets,
        },
      };
    } else if (input.role === UserRole.BUYER) {
      baseData.buyerProfile = {
        create: {
          organizationName: input.organizationName,
          buyerCategory: input.buyerCategory,
          gstin: input.gstin || null,
          state: input.state,
          city: input.city,
        },
      };
    } else if (input.role === UserRole.LOGISTICS_PARTNER) {
      baseData.logisticsProfile = {
        create: {
          companyName: input.companyName,
          fleetSize: input.fleetSize,
          serviceStates: input.serviceStates,
          vehicleTypes: input.vehicleTypes,
        },
      };
    }

    const createdUser = await tx.user.create({
      data: baseData,
      select: userProfileSelect,
    });

    await tx.auditLog.create({
      data: {
        actorId: createdUser.id,
        action: "USER_REGISTERED",
        resource: "User",
        resourceId: createdUser.id,
        metadata: { role: createdUser.role },
      },
    });

    return createdUser;
  });

  const tokens = await issueTokenPair(user);
  return { user, ...tokens };
}

export async function loginUser(input: LoginInput): Promise<AuthResult> {
  const foundUser = await prisma.user.findUnique({
    where: { email: input.email },
    select: {
      ...userProfileSelect,
      passwordHash: true,
    },
  });

  if (!foundUser) {
    throw new AppError("Invalid email or password", 401, "INVALID_CREDENTIALS");
  }

  if (!foundUser.isActive) {
    throw new AppError("Account is inactive. Please contact support.", 403, "ACCOUNT_INACTIVE");
  }

  const isPasswordValid = await verifyPassword(input.password, foundUser.passwordHash);
  if (!isPasswordValid) {
    throw new AppError("Invalid email or password", 401, "INVALID_CREDENTIALS");
  }

  const { passwordHash: _removed, ...safeUser } = foundUser;
  const tokens = await issueTokenPair(safeUser);

  return {
    user: safeUser,
    ...tokens,
  };
}

export async function refreshAuthSession(rawRefreshToken: string): Promise<AuthResult> {
  const payload = verifyRefreshToken(rawRefreshToken);
  const tokenHash = hashToken(rawRefreshToken);

  const storedToken = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: userProfileSelect,
      },
    },
  });

  if (!storedToken || storedToken.revokedAt || storedToken.expiresAt < new Date()) {
    throw new AppError("Refresh token is revoked or expired", 401, "INVALID_REFRESH_TOKEN");
  }

  if (!storedToken.user.isActive || storedToken.user.id !== payload.sub) {
    throw new AppError("User session is not valid", 401, "UNAUTHORIZED");
  }

  // Rotate refresh token: revoke old one and issue a fresh pair
  await prisma.refreshToken.update({
    where: { id: storedToken.id },
    data: { revokedAt: new Date() },
  });

  const tokens = await issueTokenPair(storedToken.user);
  return {
    user: storedToken.user,
    ...tokens,
  };
}

export async function logoutSession(rawRefreshToken?: string): Promise<void> {
  if (!rawRefreshToken) return;
  const tokenHash = hashToken(rawRefreshToken);
  await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getUserProfileById(userId: string): Promise<SafeUserWithProfile> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: userProfileSelect,
  });

  if (!user) {
    throw new AppError("User not found", 404, "USER_NOT_FOUND");
  }

  return user;
}
