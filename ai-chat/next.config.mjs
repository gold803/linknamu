/** @type {import('next').NextConfig} */
const nextConfig = {
  // mongodb 드라이버는 서버 번들에서 제외 (Node 런타임에서 require)
  experimental: { serverComponentsExternalPackages: ["mongodb"] },
};

export default nextConfig;
