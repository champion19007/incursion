/** Every page of a workspace needs its layouts, and most visits start at its Home. */
const HOME = "(all)/[workspaceSlug]/(projects)/page";
/** Who is signed in, their workspaces and their preferences: nothing can be drawn before these answer. */
const ANSWERS = ["/api/auth/me", "/api/workspaces", "/api/users/me/data/preferences"];

/**
 * Adds a small script to the start page that asks for the first answers and the workspace's files at once, for people who
 * have signed in on this browser before (lib/signed-in-before.ts). Without it they are asked for only
 * after the start files have downloaded and run, because only then does the router know the page.
 *
 * The answers are asked for first, so they never queue behind the files; the app's own fetch of the same
 * address then uses them. It stays last in the head: anywhere earlier, React finds tags it did not write
 * among its own, gives up on the page it was sent and draws it all again (errors 418 and 423).
 *
 * `data-ahead` as in lib/preload-pages.ts: one that fails is loaded again by the router.
 */
export const withEarlyFiles = (html, manifestSource) => {
  const { routes } = JSON.parse(manifestSource.slice(manifestSource.indexOf("{"), manifestSource.lastIndexOf("}") + 1));
  if (!routes[HOME]) throw new Error(`No ${HOME} in the build: update early-files.mjs.`);
  const files = new Set();
  for (let id = HOME; id; id = routes[id].parentId)
    for (const file of [routes[id].module, ...(routes[id].imports ?? [])])
      if (!html.includes(`"${file}"`)) files.add(file);
  const names = [...files].map((file) => file.replace("/assets/", "").replace(/\.js$/, "")).join(" ");
  const script = `try{if(localStorage.getItem("incursion:signed-in")==="1"){var ask=function(rel,href){var link=document.createElement("link");link.rel=rel;if(rel==="preload"){link.as="fetch";link.crossOrigin="anonymous"}link.href=href;link.dataset.ahead="";document.head.append(link)};"${ANSWERS.join(" ")}".split(" ").forEach(function(path){ask("preload",path)});"${names}".split(" ").forEach(function(name){ask("modulepreload","/assets/"+name+".js")})}}catch(error){}`;
  return html.replace("</head>", () => `<script>${script}</script></head>`);
};
