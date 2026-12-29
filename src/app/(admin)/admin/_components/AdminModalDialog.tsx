"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export interface AdminModalDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  size?: "md" | "lg" | "xl";
  onClose: () => void;
  children: ReactNode;
}

export function AdminModalDialog({
  open,
  title,
  subtitle,
  size = "md",
  onClose,
  children,
}: AdminModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss fallback for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (event: globalThis.PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (event: globalThis.PointerEvent) => {
      pressedOutside = event.target === dialog && isOutside(event);
    };
    const onPointerUp = (event: globalThis.PointerEvent) => {
      if (pressedOutside && event.target === dialog && isOutside(event)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className={`admin-modal-dialog admin-modal-dialog-${size}`}
      aria-labelledby={open ? titleId : undefined}
      aria-label={open ? undefined : title}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        const dialog = dialogRef.current;
        if (dialog) dialog.returnValue = "";
        if (open) onCloseRef.current();
      }}
    >
      {open ? (
        <div className="admin-modal-inner">
          <header className="admin-modal-head">
            <div style={{ minWidth: 0 }}>
              <h2 id={titleId} className="admin-modal-title">
                {title}
              </h2>
              {subtitle ? (
                <p className="admin-help" style={{ marginTop: 2 }}>
                  {subtitle}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className="admin-btn admin-btn-sm admin-btn-ghost"
              onClick={onClose}
              aria-label="关闭弹窗"
              title="关闭 (Esc)"
            >
              <X size={15} />
            </button>
          </header>
          <div className="admin-modal-body">{children}</div>
        </div>
      ) : null}
    </dialog>
  );
}
