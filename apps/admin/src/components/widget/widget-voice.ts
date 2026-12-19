import { withoutSoundTags } from "@lobbystack/shared/transcript";
import type { WebVoiceTranscriptTurn } from "@lobbystack/web-voice";

// What the chat and the Talk button share. The Talk button's frame loads with
// every page of a website that has it, so it takes these from here rather
// than from the chat, whose code it never needs.

/** Near-black or white, whichever reads better on the widget color (a yellow gets dark text). */
export function readableOn(hex: string): string {
  let value = hex.replace("#", "");
  if (value.length <= 4) value = [...value].map((digit) => digit + digit).join("");
  const [red, green, blue] = [0, 2, 4].map((start) => {
    const channel = Number.parseInt(value.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  // Contrast ratios against white and against zinc-900 (luminance 0.0097).
  return (luminance + 0.05) / 0.0597 > 1.05 / (luminance + 0.05) ? "#18181b" : "#ffffff";
}

// The chat's captions of a call leave out the sounds GPT-Live marks, such as
// "[tongue click]". A turn that was only a sound goes, and the other
// speaker's words on either side of it join up again. What the caller typed
// into the call shows as they typed it, in a bubble of its own. The Talk
// button shows no captions.
export function captionTurns(turns: readonly WebVoiceTranscriptTurn[]): WebVoiceTranscriptTurn[] {
  const shown: WebVoiceTranscriptTurn[] = [];
  for (const turn of turns) {
    const text = turn.typed ? turn.text : withoutSoundTags(turn.text);
    if (!text.trim()) continue;
    const last = shown.at(-1);
    if (last?.speaker === turn.speaker && !last.typed && !turn.typed) shown[shown.length - 1] = { ...last, text: last.text + text };
    else shown.push({ ...turn, text });
  }
  return shown;
}
