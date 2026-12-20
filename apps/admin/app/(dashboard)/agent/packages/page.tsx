import { LivePackagesSurface } from "@/components/live-packages-surface";
import { textRepliesEnabled } from "@/lib/text-replies-setting";

export default function AgentPackagesPage() { return <LivePackagesSurface textReplies={textRepliesEnabled()} />; }
