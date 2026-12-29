/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { v4 as uuidv4 } from "uuid";
import { ECustomImageAttributeNames, ECustomImageStatus } from "@/extensions/custom-image/types";

/** Gives each pasted image a new id and marks it for copying, so two docs never share one stored file. */
export const processAssetDuplication = (htmlContent: string): { processedHtml: string } => {
  // In a document of its own, where images do not load and no code runs: this may come from any website.
  const { body } = new DOMParser().parseFromString("", "text/html");
  body.innerHTML = htmlContent;

  let processedHtml = htmlContent;
  body.querySelectorAll("image-component").forEach((element) => {
    const src = element.getAttribute("src");
    // A full web address is not one of our stored files.
    if (!src || src.startsWith("http")) return;
    const before = element.outerHTML;
    element.setAttribute(ECustomImageAttributeNames.STATUS, ECustomImageStatus.DUPLICATING);
    element.setAttribute(ECustomImageAttributeNames.ID, uuidv4());
    processedHtml = processedHtml.replaceAll(before, element.outerHTML);
  });
  return { processedHtml };
};
