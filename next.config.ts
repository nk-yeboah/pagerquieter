import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The hosted dev preview proxies the app from a *.style.dev origin. Allow that
  // origin only when it is supplied through the environment.
  allowedDevOrigins: (process.env.NEXT_ALLOWED_DEV_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
};

export default nextConfig;

// Enable Cloudflare bindings (D1) while running `next dev`.
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

initOpenNextCloudflareForDev({ configPath: "./freebuff.wrangler.jsonc" });
