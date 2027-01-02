import type { ReactNode } from "react";
import { Dialog } from "@headlessui/react";
import { X } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { Button, getButtonStyling } from "@incursion/propel/button";
import { EModalWidth, ModalCore } from "@incursion/ui";
import { cn } from "@incursion/utils";

export const agileButton = getButtonStyling("secondary", "xl");
const inputBox =
  "w-full rounded-md border border-subtle bg-layer-1 px-2.5 text-13 font-normal text-primary placeholder:text-placeholder hover:border-strong focus-visible:border-accent-strong focus-visible:outline-none disabled:opacity-60";
export const agileInput = cn(inputBox, "h-8");
export const agileTextarea = cn(inputBox, "block py-2 leading-5");
/** A name above its control. */
export const agileField = "flex min-w-0 flex-col gap-1.5 text-13 font-medium text-primary";
export const agileHint = "text-12 leading-5 font-normal text-secondary";

/** Every agile page starts and ends its content on the same line. */
export function AgilePage({ children, wide = true }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="h-full overflow-y-auto px-page-x pt-4 pb-10">
      <div className={cn(!wide && "mx-auto max-w-5xl")}>{children}</div>
    </div>
  );
}

/** A page's name, what it is for, and its main action. */
export function AgileHeading({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-18 font-semibold text-primary">{title}</h1>
        <p className="text-13 text-secondary">{description}</p>
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </header>
  );
}

/** The parts of a page, side by side above its content. */
export function PageTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: { key: T; label: string; count?: number }[];
  value: T;
  onChange: (tab: T) => void;
}) {
  return (
    <nav aria-label={label} data-swipe-tabs={label} className="mb-4 flex gap-1">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          aria-current={tab.key === value ? "page" : undefined}
          onClick={() => onChange(tab.key)}
          className={cn(
            "h-7 cursor-pointer rounded-md px-2.5 text-13 font-medium text-secondary hover:bg-layer-transparent-hover max-md:h-10",
            tab.key === value && "bg-layer-transparent-active text-primary"
          )}
        >
          {tab.label}
          {!!tab.count && <span className="ml-1.5 text-tertiary tabular-nums">{tab.count}</span>}
        </button>
      ))}
    </nav>
  );
}

/** A thin bar for how much is done; its words stand beside it. */
export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the plain tag cannot hold or look like this
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 w-full overflow-hidden rounded-full bg-layer-3"
    >
      <div className="h-full rounded-full bg-accent-primary" style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

export function AgileDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ModalCore isOpen handleClose={onClose} width={EModalWidth.XXXL}>
      <header className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-3">
        <Dialog.Title className="min-w-0 truncate text-14 font-semibold text-primary">{title}</Dialog.Title>
        <button
          type="button"
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-secondary hover:bg-layer-transparent-hover hover:text-primary"
          aria-label={t("agile.common.close_dialog")}
          onClick={onClose}
        >
          <X className="size-4" />
        </button>
      </header>
      <div className="max-h-[75vh] overflow-y-auto p-5">{children}</div>
    </ModalCore>
  );
}

/** The end of a form in a dialog: what went wrong, then Cancel and Save. */
export function FormEnd({
  error,
  saving,
  label,
  disabled,
  onCancel,
}: {
  error: string | null;
  saving: boolean;
  label: string;
  disabled?: boolean;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {error && (
        <p role="alert" className="text-13 text-danger-primary">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="xl" onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button type="submit" variant="primary" size="xl" loading={saving} disabled={disabled}>
          {label}
        </Button>
      </div>
    </>
  );
}

export function StateLabel({ name, color }: { name: string; color?: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-13 font-medium text-primary">
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: color || "var(--bg-accent-primary)" }}
      />
      <span className="truncate">{name}</span>
    </span>
  );
}

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed border-subtle px-6 py-12 text-center">
      <p className="text-14 font-medium text-primary">{title}</p>
      <p className="max-w-md text-13 text-secondary">{children}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** Grey rows in the shape of the list that is on its way. */
export function ListLoading({ rows = 6 }: { rows?: number }) {
  const { t } = useTranslation();
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the plain tag cannot hold or look like this
    <div role="status" aria-label={t("agile.backlog.loading")} className="animate-pulse">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex h-11 items-center gap-3 border-b border-subtle px-4 last:border-b-0">
          <span className="size-3.5 rounded-sm bg-layer-3" />
          <span className="h-3 rounded-sm bg-layer-3" style={{ width: `${30 + ((index * 17) % 35)}%` }} />
        </div>
      ))}
    </div>
  );
}

export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-10 text-13 text-secondary">
      {message}
      <Button variant="secondary" size="xl" onClick={onRetry}>
        {t("agile.workbench.retry")}
      </Button>
    </div>
  );
}

/** Previous and Next; nothing at all when everything fits on one page. */
export function Pager({ page, next, onPage }: { page: number; next?: number | null; onPage: (page: number) => void }) {
  const { t } = useTranslation();
  if (page === 1 && !next) return null;
  return (
    <nav className="mt-3 flex items-center justify-end gap-2 text-12 text-secondary">
      {t("agile.workbench.page_number", { page })}
      <Button variant="secondary" size="lg" disabled={page === 1} onClick={() => onPage(page - 1)}>
        {t("agile.workbench.previous")}
      </Button>
      <Button variant="secondary" size="lg" disabled={!next} onClick={() => onPage(page + 1)}>
        {t("agile.workbench.next")}
      </Button>
    </nav>
  );
}
