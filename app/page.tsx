import { ClearanceApp } from "@/components/clearance-app";

/**
 * Single-page experience: Lobby -> War Room -> Finale -> Dossier.
 * The page itself is a server component; only the interactive shell is a client component.
 */
export default function Page() {
  return <ClearanceApp brandName={process.env.NEXT_PUBLIC_BRAND_NAME || "Devoteam"} />;
}
