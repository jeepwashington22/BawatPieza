import type { Metadata } from "next";
import PublicHubTransparency from "../transparency/[token]/public-hub-transparency";

export const metadata: Metadata = {
  title: "Hub Transparency | BawatPieza",
  robots: { index: false, follow: false },
};

export default async function HubTransparencyPage({
  params,
}: {
  params: Promise<{ deploymentSlug: string }>;
}) {
  const { deploymentSlug } = await params;
  return <PublicHubTransparency deploymentSlug={deploymentSlug} />;
}
