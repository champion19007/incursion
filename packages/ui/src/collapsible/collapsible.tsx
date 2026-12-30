/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Transition } from "@headlessui/react";
import React, { useState, useCallback } from "react";
import { cn } from "../utils";

export type TCollapsibleProps = {
  title: string | React.ReactNode;
  children: React.ReactNode;
  /** Buttons at the end of the title, shown while open. They sit beside the title's own button, not in it. */
  actions?: React.ReactNode;
  buttonRef?: React.RefObject<HTMLButtonElement>;
  className?: string;
  buttonClassName?: string;
  isOpen?: boolean;
  onToggle?: () => void;
  defaultOpen?: boolean;
};

export function Collapsible(props: TCollapsibleProps) {
  const { title, children, actions, buttonRef, className, buttonClassName, isOpen, onToggle, defaultOpen } = props;
  // state
  const [localIsOpen, setLocalIsOpen] = useState(!!defaultOpen);
  const open = isOpen ?? localIsOpen;

  // handlers
  const handleOnClick = useCallback(() => {
    if (isOpen !== undefined) {
      if (onToggle) onToggle();
    } else {
      setLocalIsOpen((prev) => !prev);
    }
  }, [isOpen, onToggle]);

  return (
    <div className={className}>
      <div className={cn(actions !== undefined && "flex items-center gap-3 border-b border-subtle pr-2.5")}>
        {title && (
          <button
            type="button"
            ref={buttonRef}
            className={cn(actions && "min-w-0", buttonClassName)}
            onClick={handleOnClick}
            aria-expanded={open}
          >
            {title}
          </button>
        )}
        {open && actions}
      </div>
      <Transition
        show={open}
        enter="transition-all duration-200 ease-out"
        enterFrom="grid-rows-[0fr] opacity-0"
        enterTo="grid-rows-[1fr] opacity-100"
        leave="transition-all duration-200 ease-out"
        leaveFrom="grid-rows-[1fr] opacity-100"
        leaveTo="grid-rows-[0fr] opacity-0"
        className="grid overflow-hidden"
      >
        <div className="min-h-0">{children}</div>
      </Transition>
    </div>
  );
}
