import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "http",
        hostname: "localhost",
        port: "54321",
        pathname: "/storage/v1/object/**",
      },
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/**",
      },
    ],
    // Next.js 16 refuses to optimize images from local IPs; local Supabase serves them from localhost.
    dangerouslyAllowLocalIP: process.env.NODE_ENV === "development",
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  typedRoutes: false,
  experimental: {
    serverActions: {
      bodySizeLimit: "100mb",
    },
  },
  // Exclude supabase folder from Next.js compilation
  pageExtensions: ["js", "jsx", "ts", "tsx", "mdx"],
};

export default nextConfig;
