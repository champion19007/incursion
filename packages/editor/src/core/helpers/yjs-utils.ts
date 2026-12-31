/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Buffer } from "buffer";
import type { JSONContent } from "@tiptap/core";
import { getSchema } from "@tiptap/core";
import { generateJSON } from "@tiptap/html";
import type { Node, Schema } from "@tiptap/pm/model";
import { prosemirrorJSONToYDoc, updateYFragment, yXmlFragmentToProseMirrorRootNode } from "y-prosemirror";
import * as Y from "yjs";
import {
  CoreEditorExtensionsWithoutProps,
  DocumentEditorExtensionsWithoutProps,
} from "@/extensions/core-without-props";

const DOCUMENT_EDITOR_EXTENSIONS = [...CoreEditorExtensionsWithoutProps, ...DocumentEditorExtensionsWithoutProps];
const documentEditorSchema = getSchema(DOCUMENT_EDITOR_EXTENSIONS);

/**
 * Joins two people's edits of the same text: `mine` and `theirs` both started from `base`.
 * ponytail: each side's change within one line counts as one block, so two edits spread over the
 * same words can leave some of them twice. Nothing is ever dropped.
 */
export const mergeDocuments = (
  base: JSONContent,
  mine: JSONContent,
  theirs: JSONContent,
  schema: Schema = documentEditorSchema
): Node => {
  const merged = prosemirrorJSONToYDoc(schema, base, "default");
  const start = Y.encodeStateAsUpdate(merged);
  for (const side of [mine, theirs]) {
    const copy = new Y.Doc();
    Y.applyUpdate(copy, start);
    updateYFragment(copy, copy.getXmlFragment("default"), schema.nodeFromJSON(side), {
      mapping: new Map(),
      isOMark: new Map(),
    });
    Y.applyUpdate(merged, Y.encodeStateAsUpdate(copy));
  }
  return yXmlFragmentToProseMirrorRootNode(merged.getXmlFragment("default"), schema);
};

/**
 * @description this function encodes binary data to base64 string
 * @param {Uint8Array} document
 * @returns {string}
 */
export const convertBinaryDataToBase64String = (document: Uint8Array): string =>
  Buffer.from(document).toString("base64");

/** A saved document (base64) in the form the editor opens. */
export const getJSONFromDocumentBinary = (document: string): JSONContent => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Buffer.from(document, "base64"));
  return yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment("default"), documentEditorSchema).toJSON();
};

/** A doc's title in the form its own small editor stores. */
export const generateTitleProsemirrorJson = (text: string): JSONContent => {
  return {
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 1 },
        ...(text
          ? {
              content: [
                {
                  type: "text",
                  text,
                },
              ],
            }
          : {}),
      },
    ],
  };
};

/**
 * @description this function generates the binary equivalent of html content for the document editor
 * @param {string} descriptionHTML - The HTML content to convert
 * @param {string} [title] - Optional title to append to the document
 * @returns {Uint8Array}
 */
export const getBinaryDataFromDocumentEditorHTMLString = (descriptionHTML: string, title?: string): Uint8Array => {
  // convert HTML to JSON
  const contentJSON = generateJSON(descriptionHTML ?? "<p></p>", DOCUMENT_EDITOR_EXTENSIONS);
  // convert JSON to Y.Doc format
  const transformedData = prosemirrorJSONToYDoc(documentEditorSchema, contentJSON, "default");

  // If title is provided, merge it into the document
  if (title != null) {
    const titleJSON = generateTitleProsemirrorJson(title);
    const titleField = prosemirrorJSONToYDoc(documentEditorSchema, titleJSON, "title");
    // Encode the title YDoc to updates and apply them to the main document
    const titleUpdates = Y.encodeStateAsUpdate(titleField);
    Y.applyUpdate(transformedData, titleUpdates);
  }

  // convert Y.Doc to Uint8Array format
  const encodedData = Y.encodeStateAsUpdate(transformedData);
  return encodedData;
};
