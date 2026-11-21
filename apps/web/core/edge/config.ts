/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** Build with VITE_BACKEND=edge to run on Cloudflare (apps/edge) instead of the Django API. */
export const isEdgeBackend = process.env.VITE_BACKEND === "edge";
