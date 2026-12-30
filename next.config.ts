import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: false,
  eslint: { ignoreDuringBuilds: true },
  // the saved rainfall file is read at run time, so hosting must ship it
  outputFileTracingIncludes: { '/api/**': ['./data/rain-darchula.json'] },
};

export default nextConfig;
