import type { Metadata } from "next";
import PublicHubTransparency from "./public-hub-transparency";

export const metadata: Metadata = {
  title: "Hub Transparency | BawatPieza",
  robots: { index: false, follow: false },
};

export default async function HubTransparencyPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <PublicHubTransparency token={token} deploymentLabel="Shared hub" />
  );
}
