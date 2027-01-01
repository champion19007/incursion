// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

export type TEmbed = { name: "Figma" | "Loom" | "YouTube"; src: string };

/** The page that shows a Figma, Loom or YouTube link inside ours, or null for any other link. */
export const embedOf = (link: string): TEmbed | null => {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^(?:www|m)\./, "");

  if (host === "figma.com" && /^\/[\w-]+\/[0-9a-zA-Z]{22,128}(?:\/|$)/.test(url.pathname)) {
    url.hostname = "embed.figma.com";
    url.searchParams.set("embed-host", "incursion");
    return { name: "Figma", src: url.href };
  }

  const loom = host === "loom.com" && /^\/share\/([0-9a-f]{32})(?:\/|$)/.exec(url.pathname)?.[1];
  if (loom) return { name: "Loom", src: `https://www.loom.com/embed/${loom}` };

  const video =
    host === "youtu.be"
      ? url.pathname.slice(1)
      : host === "youtube.com"
        ? (url.searchParams.get("v") ?? /^\/(?:shorts|live)\/([^/]+)/.exec(url.pathname)?.[1])
        : null;
  if (!video || !/^[\w-]{11}$/.test(video)) return null;
  // Only plain seconds ("90" or "90s"); a video with any other start time plays from the beginning.
  const start = /^(\d+)s?$/.exec(url.searchParams.get("t") ?? "")?.[1];
  return {
    name: "YouTube",
    src: `https://www.youtube-nocookie.com/embed/${video}${start ? `?start=${start}` : ""}`,
  };
};

/** What an embed's iframe may do. YouTube refuses to play for a page that hides its address. */
export const EMBED_FRAME = {
  allow: "fullscreen; encrypted-media; picture-in-picture",
  // It may sign people in to its own service in a new window, but never move our page somewhere else.
  sandbox: "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation",
  referrerPolicy: "strict-origin-when-cross-origin",
} as const;
