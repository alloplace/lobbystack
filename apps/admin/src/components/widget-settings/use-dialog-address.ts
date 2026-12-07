"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

// The open widget dialog, in the page's address: ?widget=<id> for a widget's
// dialog, ?widget=new for New widget. The browser's Back then closes the
// dialog instead of leaving the page, and a link or a reload opens it again.
// Next.js keeps its router in step with window.history's pushState and
// replaceState (its "Native History API" guide), so the page isn't fetched again.

/** The address's name for the open dialog. */
export const DIALOG_PARAM = "widget";
/** What it says for the New widget dialog. */
export const NEW_WIDGET_DIALOG = "new";

/** Marks a history entry added for a dialog, which closing the dialog steps back from. */
const DIALOG_ENTRY = "lobbystackWidgetDialog";

function dialogInAddress(): string | null {
  return new URLSearchParams(window.location.search).get(DIALOG_PARAM);
}

function addressWith(dialog: string | null): string {
  const url = new URL(window.location.href);
  if (dialog) url.searchParams.set(DIALOG_PARAM, dialog);
  else url.searchParams.delete(DIALOG_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

function onDialogEntry(): boolean {
  const state: unknown = window.history.state;
  return typeof state === "object" && state !== null && (state as Record<string, unknown>)[DIALOG_ENTRY] === true;
}

type DialogAddressOptions = {
  /** The widgets are in, so a widget an address names can be looked up. */
  ready: boolean;
  /** Back took the open dialog's entry away: close it as its X does. A dialog still open after this, asking about unsaved changes, gets its entry back. */
  onBack: () => void;
  /** Opens the dialog an address names, from a link, a reload or Forward; false when it can't, such as a widget that isn't there. */
  onLink: (dialog: string) => boolean;
};

/**
 * Keeps `open`, the dialog the page shows (null for none), in the address.
 * Opening a dialog adds a history entry, switching to another replaces it,
 * and closing one steps back from it, so Back then leaves the page as before.
 */
export function useDialogAddress(open: string | null, { ready, onBack, onLink }: DialogAddressOptions) {
  // Back and Forward bump it, so the address follows what the page did about them.
  const [moves, setMoves] = useState(0);
  const linked = useRef(false);
  const openFromLink = useEffectEvent(onLink);
  const closeFromBack = useEffectEvent(onBack);

  const answerMove = useEffectEvent(() => {
    const named = dialogInAddress();
    if (named === open) return;
    if (named === null) closeFromBack();
    else openFromLink(named);
    setMoves((count) => count + 1);
  });

  useEffect(() => {
    const onPopState = () => answerMove();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    // An address that names a dialog waits for the widgets, then opens it once.
    if (!ready) return;
    if (!linked.current) {
      linked.current = true;
      const named = dialogInAddress();
      if (named && named !== open && openFromLink(named)) return;
    }
    const named = dialogInAddress();
    if (open === named) {
      // Opened from a link, on the page's own entry: an entry of its own lets Back close it on this page.
      if (open && !onDialogEntry()) {
        window.history.replaceState(null, "", addressWith(null));
        window.history.pushState({ [DIALOG_ENTRY]: true }, "", addressWith(open));
      }
      return;
    }
    if (open) {
      if (onDialogEntry()) window.history.replaceState({ [DIALOG_ENTRY]: true }, "", addressWith(open));
      else window.history.pushState({ [DIALOG_ENTRY]: true }, "", addressWith(open));
    } else if (onDialogEntry()) {
      window.history.back();
    } else {
      window.history.replaceState(null, "", addressWith(null));
    }
  }, [ready, open, moves]);
}
