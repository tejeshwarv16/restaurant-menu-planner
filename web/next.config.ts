import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // kokoro-js reads its voice files from its own folder at runtime, so load it from node_modules instead of bundling it.
  serverExternalPackages: ["kokoro-js"],
};

export default nextConfig;
