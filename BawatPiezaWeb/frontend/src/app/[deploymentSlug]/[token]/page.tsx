import type { Metadata } from "next";
import PublicHubTransparency from "../../transparency/[token]/public-hub-transparency";

export const metadata: Metadata = {
  title: "Hub Transparency | BawatPieza",
  robots: { index: false, follow: false },
};

export default async function HubTransparencyPage({
  params,
}: {
  params: Promise<{ deploymentSlug: string; token: string }>;
}) {
  const { deploymentSlug, token } = await params;
  return (
    <PublicHubTransparency
      token={token}
      deploymentLabel={deploymentSlug}
    />
  );
}
