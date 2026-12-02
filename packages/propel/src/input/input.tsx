/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import * as React from "react";
import { Input as BaseInput } from "@base-ui-components/react/input";
// helpers
import { cn } from "../utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  mode?: "primary" | "transparent" | "true-transparent";
  inputSize?: "xs" | "sm" | "md";
  hasError?: boolean;
}

const Input = React.forwardRef(function Input(props: InputProps, ref: React.ForwardedRef<HTMLInputElement>) {
  const {
    id,
    type,
    name,
    mode = "primary",
    inputSize = "sm",
    hasError = false,
    className = "",
    autoComplete = "off",
    ...rest
  } = props;

  return (
    <BaseInput
      id={id}
      ref={ref}
      type={type}
      name={name}
      className={cn(
        "placeholder-tertiary block rounded-md border-subtle-1 bg-layer-2 text-13 focus-visible:outline-none",
        {
          "rounded-md border border-subtle focus-visible:border-accent-strong focus-visible:ring-2 focus-visible:ring-accent-strong/20":
            mode === "primary",
          "rounded-sm border-none bg-transparent ring-0 transition-all focus-visible:ring-2 focus-visible:ring-accent-strong/40":
            mode === "transparent",
          "rounded-sm border-none bg-transparent ring-0 focus-visible:ring-2 focus-visible:ring-accent-strong/40":
            mode === "true-transparent",
          "border-danger-strong focus-visible:border-danger-strong focus-visible:ring-danger-strong/20": hasError,
          "px-1.5 py-1": inputSize === "xs",
          "px-3 py-2": inputSize === "sm",
          "p-3": inputSize === "md",
        },
        className
      )}
      aria-invalid={hasError || undefined}
      autoComplete={autoComplete}
      {...rest}
    />
  );
});

Input.displayName = "form-input-field";

export { Input };
