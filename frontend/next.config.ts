import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
  },
  async rewrites() {
    const isDev = process.env.NODE_ENV === "development";
    const configuredBackend = process.env.BACKEND_URL?.trim();

    // Proxy backend routes in local dev; Vercel routes them via vercel.json in production.
    if (!isDev && !configuredBackend) {
      return [];
    }

    const backendOrigin = (configuredBackend || "http://127.0.0.1:8000").replace(
      /\/+$/,
      ""
    );

    return [
      { source: "/auth/:path*", destination: `${backendOrigin}/auth/:path*` },
      { source: "/submissions", destination: `${backendOrigin}/submissions` },
      {
        source: "/submissions/:path*",
        destination: `${backendOrigin}/submissions/:path*`,
      },
      { source: "/docs", destination: `${backendOrigin}/docs` },
      { source: "/redoc", destination: `${backendOrigin}/redoc` },
      { source: "/openapi.json", destination: `${backendOrigin}/openapi.json` },
      { source: "/health", destination: `${backendOrigin}/health` },
    ];
  },
};

export default nextConfig;
