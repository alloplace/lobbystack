import { LivePackageEditor } from "@/components/packages/live-package-editor";
import { textRepliesEnabled } from "@/lib/text-replies-setting";

export default async function AgentPackagePage({ params }: { params: Promise<{ packageId: string }> }) {
  const { packageId } = await params;
  return <LivePackageEditor packageId={packageId} textReplies={textRepliesEnabled()} />;
}
