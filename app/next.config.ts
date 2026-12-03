import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // sharp is on Next.js's automatic list; node:sqlite is a Node built-in.
  serverExternalPackages: ['sharp'],
  // The project keeps its own app/AGENTS.md; do not let `next dev` rewrite it.
  agentRules: false,
  experimental: { agentUpgrade: false },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
