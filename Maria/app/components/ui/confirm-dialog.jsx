"use client";

import { useEffect, useId, useRef } from "react";

import Button from "./button";
import { surfaceClasses } from "./surface";

/**
 * Confirmation modal on the native <dialog>: focus
 * trapping, the top layer, inertness behind and Escape-to-close all come free.
 */
export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  confirmVariant = "danger",
  cancelLabel = "Cancel",
  pending = false,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog) {
      return;
    }

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      // Named from the heading below. A heading inside a dialog does not
      // contribute to its accessible name on its own, so without these the
      // modal announces as an unnamed "dialog" — and the one thing a
      // destructive confirmation has to say is what it is confirming.
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      // Escape and backdrop dismissal both route through the same handler as
      // the Cancel button, so React state never drifts from the DOM state.
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) {
          onCancel();
        }
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current && !pending) {
          onCancel();
        }
      }}
      // No padding here on purpose: padding on the <dialog> itself counts as
      // part of the element, so clicking it would read as a backdrop click and
      // dismiss the dialog. The inner wrapper owns the spacing instead.
      className={surfaceClasses({
        variant: "solid",
        className:
          "m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl p-0 text-ink backdrop:bg-black/70 max-sm:max-h-[calc(100dvh-2rem)] max-sm:overflow-y-auto",
      })}
    >
      <div
        className="p-6 max-sm:p-4"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">
          {title}
        </h2>

        <p id={descriptionId} className="mt-2 text-sm text-ink/60">
          {description}
        </p>

        <div className="mt-6 flex flex-wrap justify-end gap-3 max-sm:flex-col-reverse max-sm:gap-2 max-sm:[&>button]:w-full">
          <Button variant="secondary" onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button
            variant={confirmVariant}
            onClick={onConfirm}
            disabled={pending}
          >
            {pending ? "Working…" : confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
