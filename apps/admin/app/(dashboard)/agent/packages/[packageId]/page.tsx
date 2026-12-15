import { LivePackageEditor } from "@/components/packages/live-package-editor";

export default async function AgentPackagePage({ params }: { params: Promise<{ packageId: string }> }) {
  const { packageId } = await params;
  return <LivePackageEditor packageId={packageId} />;
}
