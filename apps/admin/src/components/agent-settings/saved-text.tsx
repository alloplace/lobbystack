// A text setting that's edited in a dialog, such as the greeting, shows its
// saved words in its row, so someone can read them, and tell one
// receptionist's from another's, without opening the dialog. Long ones are cut
// to three lines; the dialog shows them whole.

export function SavedText({ children }: { children: string }) {
  return (
    <p className="mt-1 line-clamp-3 border-l-2 border-border pl-3 text-sm break-words whitespace-pre-line text-foreground" data-testid="saved-text">
      {children}
    </p>
  );
}
