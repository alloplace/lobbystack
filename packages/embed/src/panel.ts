/**
 * The chat's panel on a phone. The loader's styles make the open panel cover
 * the whole screen there (PHONE_LAYOUT), with the chat's own close button in
 * place of the bubble. While it does, this keeps the page behind it from
 * scrolling, and keeps the panel inside the part of the screen the visitor can
 * see: when the on-screen keyboard opens, Android's Chrome and iOS's Safari
 * shrink only that part, and would otherwise hide the chat's message box
 * behind the keyboard or push its header off the screen.
 */

/** The screens the open chat covers whole: phones, upright or on their side. Kept equal to the media query in the loader's styles. */
export const PHONE_LAYOUT = "(max-width: 480px), (max-height: 500px)";

// Below this many pixels shorter than the window, the visible part isn't a keyboard's doing, as when toolbars hide.
const KEYBOARD_MIN_PX = 120;

export type PhonePanel = {
  /** The panel opened or closed. */
  setOpen: (open: boolean) => void;
};

export function phonePanel(holder: HTMLElement): PhonePanel {
  const phone = typeof window.matchMedia === "function" ? window.matchMedia(PHONE_LAYOUT) : null;
  let open = false;
  let covering = false;
  let frameRequest: number | undefined;
  // The page's own overflow style, given back when the panel closes.
  let pageOverflow: string | null = null;

  function fitToVisibleArea(): void {
    frameRequest = undefined;
    const viewport = window.visualViewport;
    // A visitor who zoomed in on the page sees part of it: the panel then keeps to the layout.
    if (!covering || !viewport || Math.abs(viewport.scale - 1) > 0.01) {
      clearFit();
      return;
    }
    holder.style.top = `${Math.round(viewport.offsetTop)}px`;
    holder.style.height = `${Math.round(viewport.height)}px`;
    holder.style.bottom = "auto";
    // Above the keyboard there is no home indicator to keep clear of.
    if (window.innerHeight - viewport.height > KEYBOARD_MIN_PX) holder.style.paddingBottom = "0px";
    else holder.style.removeProperty("padding-bottom");
  }

  function clearFit(): void {
    for (const property of ["top", "height", "bottom", "padding-bottom"]) holder.style.removeProperty(property);
  }

  function scheduleFit(): void {
    if (frameRequest === undefined) frameRequest = window.requestAnimationFrame(fitToVisibleArea);
  }

  function lockPage(locked: boolean): void {
    const root = document.documentElement;
    if (locked && pageOverflow === null) {
      pageOverflow = root.style.overflow;
      root.style.overflow = "hidden";
    } else if (!locked && pageOverflow !== null) {
      root.style.overflow = pageOverflow;
      pageOverflow = null;
    }
  }

  function update(): void {
    const next = open && Boolean(phone?.matches);
    if (next === covering) return;
    covering = next;
    lockPage(covering);
    const viewport = window.visualViewport;
    if (covering) {
      viewport?.addEventListener("resize", scheduleFit);
      viewport?.addEventListener("scroll", scheduleFit);
      scheduleFit();
    } else {
      viewport?.removeEventListener("resize", scheduleFit);
      viewport?.removeEventListener("scroll", scheduleFit);
      // A fit already asked for finds the panel closed, and leaves it so.
      clearFit();
    }
  }

  // Turning the phone, or resizing a window, can move the page in or out of the phone layout.
  phone?.addEventListener?.("change", update);

  return {
    setOpen(next) {
      open = next;
      update();
    },
  };
}
