import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compress: true,
  poweredByHeader: false,
  images: {
    qualities: [75, 95],
  },
  experimental: {
    turbopackUseSystemTlsCerts: true,
    optimizePackageImports: ["lucide-react"],
  },
};

export default nextConfig;
