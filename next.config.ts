import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: __dirname,
  // hide the floating Next.js dev-tools badge (bottom-left "N") in dev mode
  devIndicators: false,
};

export default nextConfig;
