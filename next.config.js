/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [
      {
        source: '/api/simplify/:path*',
        destination: 'https://fastapi.simplifyth.com:8083/:path*',
      },
    ];
  },
};

module.exports = nextConfig;
