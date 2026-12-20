import { LivePackageSentSurface } from "@/components/packages/live-package-sent-surface";
import { textRepliesEnabled } from "@/lib/text-replies-setting";

export default function AgentPackagesSentPage() { return <LivePackageSentSurface textReplies={textRepliesEnabled()} />; }
