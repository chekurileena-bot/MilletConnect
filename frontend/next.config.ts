import type { NextConfig } from "next";

const allowLocalhostImages = process.env.ALLOW_LOCALHOST_IMAGES !== "false";

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "images.pexels.com" },
      ...(allowLocalhostImages
        ? [{ protocol: "http" as const, hostname: "localhost" }]
        : []),
    ],
  },
  async rewrites() {
    const backendOrigin = process.env.BACKEND_URL?.trim().replace(/\/+$/, "");
    if (!backendOrigin) return [];
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
