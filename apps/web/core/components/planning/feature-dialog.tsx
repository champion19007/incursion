import type { ReactNode } from "react";
import { Dialog } from "@headlessui/react";
import { X } from "lucide-react";
import { useTranslation } from "@plane/i18n";
import { EModalWidth, ModalCore } from "@plane/ui";

export function FeatureDialog({
  title,
  children,
  onClose,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <ModalCore isOpen handleClose={busy ? undefined : onClose} width={EModalWidth.XXL}>
      <header className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-4">
        <Dialog.Title className="text-base font-semibold text-primary">{title}</Dialog.Title>
        <button
          type="button"
          disabled={busy}
          aria-label={t("agile.common.close_dialog")}
          onClick={onClose}
          className="flex size-11 items-center justify-center rounded text-secondary hover:bg-layer-2 focus-visible:outline-2 focus-visible:outline-accent-strong disabled:opacity-50"
        >
          <X size={18} />
        </button>
      </header>
      <div className="p-5 [&>form]:border-0 [&>form]:p-0">{children}</div>
    </ModalCore>
  );
}
