import { cn } from "@/lib/utils";

// The red asterisk after the label of a field a form can't do without, as on
// the Autoresponders pages (docs/features/info-packages.md#know-what-keeps-a-package-from-sending).
// It is only drawn: the field itself tells a screen reader it is required
// (aria-required), and RequiredNote, at the top of the form, says what the
// asterisk means.

/** The asterisk, after a label's words; inside a FieldLabel, whose gap is wide, give it -ml-1. */
export function RequiredMark({ className }: { className?: string | undefined }) {
  return <span aria-hidden="true" className={cn("text-destructive", className)}>*</span>;
}

/** The line that says what the asterisk means, in the form's own words: the asterisk in them is drawn red. */
export function RequiredNote({ text, className }: { text: string; className?: string | undefined }) {
  const [before, ...after] = text.split("*");
  return (
    <p className={cn("text-xs text-muted-foreground", className)} data-testid="required-note">
      {before}
      {after.length ? <><span className="text-destructive">*</span>{after.join("*")}</> : null}
    </p>
  );
}
