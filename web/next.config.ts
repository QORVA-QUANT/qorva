import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The npm workspace root (apps/qorva) holds node_modules and the lockfile.
  turbopack: { root: path.join(__dirname, "..") },
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@qorva/config", "@qorva/scanner", "@qorva/pqc-sdk"],
  // Dev only: lets a phone on the same Wi-Fi load the dev scripts.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*"],
};

export default nextConfig;
