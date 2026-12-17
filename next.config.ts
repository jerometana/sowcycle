import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  cacheOnFrontEndNav: true,
  reloadOnOnline: true,
  disable: process.env.NODE_ENV === "development",
  workboxOptions: {
    importScripts: ["/push-sw.js"],
  },
});

const nextConfig: NextConfig = {
  transpilePackages: ["@sowcycle/core"],
  // CI runs `npm run lint`; keep Vercel builds as they were, without a lint gate.
  eslint: { ignoreDuringBuilds: true },
};

export default withPWA(nextConfig);
