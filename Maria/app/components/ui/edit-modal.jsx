"use client";

import { useEffect, useId, useRef } from "react";

import { useReducedMotion } from "@/app/components/use-reduced-motion";

import { playReveal } from "./reveal-animation";
import { SHEET_WIDTH_CLASS, surfaceClasses } from "./surface";

/**
 * The fold, in milliseconds. Must match `.edit-dialog[data-closing]` in
 * globals.css: the animation is CSS, but a <dialog> is closed by script, and
 * the script has to know when the fold has finished.
 */
const CLOSE_MS = 340;

const SIZES = {
  banner: {
    dialog:
      "max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[min(75rem,calc((100dvh-7rem)*var(--aspect-banner)))]",
    content: "p-3 sm:p-5",
  },
  detail: {
    dialog: "max-h-[calc(100dvh-3rem)] w-[calc(100%-2rem)] max-w-xl",
    content: "edit-detail-content relative",
  },
  sheet: {
    dialog: `max-h-[calc(100dvh-3rem)] w-[calc(100%-2rem)] ${SHEET_WIDTH_CLASS}`,
    content: "p-6 max-sm:p-4 sm:p-8",
  },
  preview: {
    dialog:
      "[--preview-width:calc((100dvh-8rem)*16/9)] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[calc(var(--preview-width)+2.5rem+2px)] max-sm:h-[calc(100dvh-1rem)] max-sm:max-h-[calc(100dvh-1rem)] max-sm:w-[calc(100%-1rem)] max-sm:max-w-none max-sm:overflow-hidden",
    content: "p-4 max-sm:h-full max-sm:p-2 sm:p-5",
  },
};

/**
 * The sheet an edit is made on. A native <dialog>, so the focus trap, the top
 * layer, the inertness behind it and Escape all come free — the same reasoning
 * as confirm-dialog.jsx, one size up.
 *
 * The opening is `.edit-dialog` in globals.css and is the creation sheet's own,
 * to the millisecond: a slit fades in, unfolds, and the contents arrive after
 * it. That is not decoration. This modal holds the creation form itself, so a
 * different entrance would say it was a different sheet.
 *
 * `data-closing` is written straight onto the element rather than through
 * state, the way campaign-map.jsx writes its own: it exists to start a CSS
 * animation and nothing in React renders from it, so a render is a round trip
 * for nothing.
 *
 * The heading is `sr-only` by design: a dialog needs an accessible name, and a
 * visible one would put a line above the form that the creation sheet has not.
 *
 * The default width and padding are the creation panel's — SHEET_WIDTH_CLASS
 * and PANEL_CLASSES in surface.js. The sheet is not meant to resemble the
 * creation sheet; it is meant to be it.
 */
export default function EditModal({
  open,
  title,
  busy = false,
  size = "sheet",
  onClose,
  onAfterClose,
  children,
}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const sizing = SIZES[size] ?? SIZES.sheet;
  const detail = size === "detail";
  const overflow =
    size === "banner" ? "overflow-hidden" : "scroll-gold overflow-y-auto";

  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog) {
      return undefined;
    }

    if (open) {
      // Caught mid-fold: the attribute comes off, which restarts the opening
      // animation from wherever the collapse had got to.
      delete dialog.dataset.closing;

      if (!dialog.open) {
        dialog.showModal();
      }

      if (detail && !reduceMotion) {
        playReveal(dialog, "table-detail-unfold", true)?.catch(() => {});
      }
      return undefined;
    }

    if (!dialog.open) {
      return undefined;
    }

    if (reduceMotion) {
      dialog.close();
      return undefined;
    }

    dialog.dataset.closing = "";

    function finish() {
      dialog.close();
      delete dialog.dataset.closing;
    }

    if (detail) {
      let active = true;
      Promise.resolve(playReveal(dialog, "table-detail-unfold", false)).then(
        () => {
          if (active) finish();
        },
        () => {},
      );
      return () => {
        active = false;
      };
    }

    const timer = setTimeout(finish, CLOSE_MS);

    return () => clearTimeout(timer);
  }, [detail, open, reduceMotion]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onAfterClose}
      // Escape and a press on the backdrop both route through the same handler
      // the Cancel button uses, so React state never drifts from the DOM state.
      // Prevented in both cases: the fold has to play before the close lands.
      onCancel={(event) => {
        event.preventDefault();

        if (!busy) {
          onClose();
        }
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current && !busy) {
          onClose();
        }
      }}
      // No padding on the <dialog> itself: padding counts as part of the
      // element, so a press on it would read as a backdrop press and dismiss
      // the sheet. The wrapper inside owns the spacing.
      className={
        detail
          ? `edit-dialog edit-dialog-detail table-detail-reveal m-auto ${sizing.dialog} overflow-visible rounded-2xl border-0 bg-transparent p-0 text-ink shadow-none backdrop:bg-black/50`
          : surfaceClasses({
              variant: "solid",
              glow: true,
              className:
                `edit-dialog m-auto ${sizing.dialog} ${overflow} ` +
                "rounded-2xl p-0 text-ink backdrop:bg-black/50",
            })
      }
    >
      {/* One element child, which is what `.edit-dialog > *` animates in. */}
      <div
        className={sizing.content}
        inert={detail && !open ? true : undefined}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="sr-only">
          {title}
        </h2>

        {children}
      </div>
    </dialog>
  );
}
