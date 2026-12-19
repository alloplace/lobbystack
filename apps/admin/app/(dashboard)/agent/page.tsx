import { LiveAgentBasicSettingsSurface } from "@/components/live-agent-basic-settings-surface";
import { textRepliesEnabled } from "@/lib/text-replies-setting";

/** AI settings; Answer texts and the SMS instructions show only where AI_TEXT_REPLIES_ENABLED is on. */
export default function AgentPage() { return <LiveAgentBasicSettingsSurface textReplies={textRepliesEnabled()} />; }
