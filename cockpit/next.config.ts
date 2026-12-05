import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The scroll-driven landing page is served from public/landing.html at "/".
  async rewrites() {
    return { beforeFiles: [{ source: "/", destination: "/landing.html" }], afterFiles: [], fallback: [] };
  },
};

export default nextConfig;
