/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Loads one translation file. Kept at the top of src so "./locales" means src/locales here and
// dist/locales in the built file (tsdown copies the folder there), with no symlink needed.
// Windows checkouts without symlink support turned the old symlink into a plain file, and the
// web build then shipped without any translations.
export const loadLocale = (language: string, namespace: string) => import(`./locales/${language}/${namespace}.json`);
