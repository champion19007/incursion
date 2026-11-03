import type { ReactNode } from "react";
import { Dialog } from "@headlessui/react";
import { X } from "lucide-react";
import { useTranslation } from "@plane/i18n";
import { EModalWidth, ModalCore } from "@plane/ui";

export const agileButton = "qa-button";
export const agileInput = "qa-input";

export function AgileDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ModalCore isOpen handleClose={onClose} width={EModalWidth.XXXL} className="qa-dialog">
      <header className="qa-dialog-heading">
        <Dialog.Title className="text-base font-semibold text-primary">{title}</Dialog.Title>
        <button type="button" className="qa-icon-button" aria-label={t("agile.common.close_dialog")} onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="qa-dialog-body">{children}</div>
    </ModalCore>
  );
}

export function StateLabel({ name, color }: { name: string; color?: string }) {
  return (
    <span className="qa-state">
      <span
        aria-hidden="true"
        className="qa-state-dot"
        style={{ backgroundColor: color || "var(--bg-accent-primary)" }}
      />
      {name}
    </span>
  );
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="qa-empty">
      <p className="text-sm font-medium text-primary">{title}</p>
      <p className="text-sm mt-1 text-secondary">{children}</p>
    </div>
  );
}
