import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  poweredByHeader: false,
  // API clients (Python, CLI, Slicer) can use the web origin too. They send their own token.
  async rewrites() {
    const api = process.env.MRIONE_API_URL ?? "http://127.0.0.1:8300";
    return [
      { source: "/v1/:path*", destination: `${api}/v1/:path*` },
      { source: "/openapi.json", destination: `${api}/openapi.json` },
      { source: "/docs", destination: `${api}/docs` },
      { source: "/healthz", destination: `${api}/healthz` },
      { source: "/readyz", destination: `${api}/readyz` },
    ];
  },
};

export default nextConfig;
