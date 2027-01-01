/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { EditorRefApi, CollaborationState } from "@incursion/editor";
// package editor
import { convertBinaryDataToBase64String, getBinaryDataFromDocumentEditorHTMLString } from "@incursion/editor";
// package types
import type { TDocumentPayload } from "@incursion/types";
// hooks
import useAutoSave from "@/hooks/use-auto-save";
import type { TPageInstance } from "@/store/pages/base-page";

type TArgs = {
  editorRef: React.RefObject<EditorRefApi>;
  fetchPageDescription: () => Promise<ArrayBuffer>;
  collaborationState: CollaborationState | null;
  updatePageDescription: (data: TDocumentPayload) => Promise<void>;
  page: TPageInstance;
};

export const usePageFallback = (args: TArgs) => {
  const { editorRef, fetchPageDescription, collaborationState, updatePageDescription, page } = args;
  const hasShownFallbackToast = useRef(false);

  // The page whose content was loaded over plain requests
  const [loadedPageId, setLoadedPageId] = useState<string | undefined>();

  // Derive connection failure from collaboration state
  const hasConnectionFailed = collaborationState?.stage.kind === "disconnected";

  const handleUpdateDescription = useCallback(async () => {
    const editor = editorRef.current;
    if (!editor || !page.isContentEditable) return;

    if (!hasConnectionFailed) {
      try {
        const { binary, html, json } = editor.getDocument();
        if (!binary || !html || !json) return;
        if (html === page.description_html) return;
        const encodedBinary = convertBinaryDataToBase64String(binary);
        await updatePageDescription({
          description_binary: encodedBinary,
          description_html: html,
          description_json: json,
        });
      } catch (error) {
        console.error("Failed to sync live doc preview:", error);
      }
      return;
    }

    // Show toast notification when fallback mechanism kicks in (only once)
    if (!hasShownFallbackToast.current) {
      console.warn("Websocket Connection lost, your changes are being saved using backup mechanism.");
      hasShownFallbackToast.current = true;
    }

    try {
      const latestEncodedDescription = await fetchPageDescription();
      let latestDecodedDescription: Uint8Array;
      if (latestEncodedDescription && latestEncodedDescription.byteLength > 0) {
        latestDecodedDescription = new Uint8Array(latestEncodedDescription);
      } else {
        const pageDescriptionHtml = page.description_html;
        latestDecodedDescription = getBinaryDataFromDocumentEditorHTMLString(
          pageDescriptionHtml ?? "<p></p>",
          page.name
        );
      }

      editor.setProviderDocument(latestDecodedDescription);
      setLoadedPageId(page.id);
      const { binary, html, json } = editor.getDocument();
      if (!binary || !json) return;
      const encodedBinary = convertBinaryDataToBase64String(binary);

      await updatePageDescription({
        description_binary: encodedBinary,
        description_html: html,
        description_json: json,
      });
    } catch (error: any) {
      console.error(error);
    }
  }, [
    editorRef,
    fetchPageDescription,
    hasConnectionFailed,
    updatePageDescription,
    page.description_html,
    page.id,
    page.isContentEditable,
    page.name,
  ]);

  useEffect(() => {
    if (hasConnectionFailed) {
      // oxlint-disable-next-line react/set-state-in-effect -- saves to the server; the state says the doc has loaded
      handleUpdateDescription();
    } else {
      // Reset toast flag when connection is restored
      hasShownFallbackToast.current = false;
    }
  }, [handleUpdateDescription, hasConnectionFailed]);

  useAutoSave(handleUpdateDescription);

  return { hasLoadedFallback: loadedPageId !== undefined && loadedPageId === page.id };
};
