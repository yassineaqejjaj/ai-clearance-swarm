/** @type {import('next').NextConfig} */
const nextConfig = {
  // Skills are read from disk at runtime by the API routes: ship them with the functions.
  outputFileTracingIncludes: {
    "/api/run": ["./skills/**/*"],
  },
};
export default nextConfig;
