import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
  // The 3D Hardware Lab runs learners' MicroPython in a worker that reads live inputs (buttons,
  // sensors) through SharedArrayBuffer, which browsers only allow on cross-origin-isolated pages.
  // The page loads nothing from other origins, so isolating it breaks nothing.
  async headers() {
    return [{
      source: "/hardware-lab",
      headers: [
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
      ],
    }, {
      // A worker started by an isolated page must itself be served with COEP, or the browser blocks it.
      source: "/micropython/:path*",
      headers: [
        { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      ],
    }];
  },
};

export default nextConfig;
