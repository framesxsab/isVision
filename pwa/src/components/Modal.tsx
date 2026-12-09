import { useEffect, type ReactNode } from "react";
import { FocusTrap } from "@/core/a11y/FocusTrap";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

export function Modal({ open, onClose, title, children }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div className="fixed inset-0 bg-black/70" aria-hidden="true" />
      <FocusTrap active>
        <div
          className="relative bg-surface-1 border border-surface-border rounded-2xl p-6 max-w-md w-full max-h-[90vh] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-title"
        >
          <h2 id="modal-title" className="text-xl font-bold text-stone-50 mb-4">
            {title}
          </h2>
          {children}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 min-h-touch min-w-touch text-stone-300 hover:text-stone-50 rounded-lg focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-1 transition-colors"
            aria-label="Close dialog"
          >
            ✕
          </button>
        </div>
      </FocusTrap>
    </div>
  );
}
