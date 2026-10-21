import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: [
    "@gl/scene-core",
    "@gl/nodes",
    "@gl/viewer-web",
    "@gl/editor-web",
    "@gl/api-client",
    "@gl/ui-web",
    "three",
  ],
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
