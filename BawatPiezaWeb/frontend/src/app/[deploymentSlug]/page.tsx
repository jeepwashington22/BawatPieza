import LandingPage from "@/components/LandingPage";

export default async function HubTransparencyPage({
  params,
}: {
  params: Promise<{ deploymentSlug: string }>;
}) {
  const { deploymentSlug } = await params;
  return <LandingPage key={deploymentSlug} deploymentSlug={deploymentSlug} />;
}
