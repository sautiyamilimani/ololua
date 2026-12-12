import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["10.0.62.42","olulua.vercel.app","23ab-102-0-37-166.ngrok-free.app","ed18-102-210-25-18.ngrok-free.app","38e8-197-248-27-175.ngrok-free.app","30d5-105-161-194-57.ngrok-free.app","d39d-197-248-27-175.ngrok-free.app","10.0.41.166","3e8d-102-0-37-166.ngrok-free.app","8c32-197-248-27-175.ngrok-free.app","10.71.185.225","10.16.3.79","192.168.137.170","192.168.137.1","10.16.12.84","10.0.35.193"," 192.168.137.157","10.191.174.225"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
