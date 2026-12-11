/** @type {import('next').NextConfig} */
const nextConfig = {
  // Files read from disk at runtime by the API routes: ship them with the functions.
  outputFileTracingIncludes: {
    // Skills (agent playbooks).
    "/api/run": ["./skills/**/*"],
    // Brand assets (logo + icon PNGs) embedded in the Word dossier and the executive deck.
    "/api/docx": ["./public/brand/**/*"],
    "/api/pptx": ["./public/brand/**/*"],
  },
};
export default nextConfig;
