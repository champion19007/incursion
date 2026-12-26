# First sign-in: problems found and the plan to fix them

Found on 7 December 2026 by walking through a brand-new account on a local copy (signed out,
browser storage cleared), plus reading the sign-in code. Steps are in order of how much they
hurt a new person.

## Already fixed (PR "first-run fixes")

- **"Go back" on Create your workspace.** It was the first page after sign-up, and the button
  went back to the sign-up form. It now shows only to people who already belong to a workspace.
- **"Back" on step 1 of the welcome tour.** Removed; steps 2 and later keep it.
- **Old green "Q" logo** on the server pages ("Couldn't sign you in", the magic-link and
  accept-ownership pages, the public board): now the Incursion mark and blue.

## Fixed next (PR "first sign-in, all 8")

1. **New visitors landed on "Log in… Welcome back".** A browser that has never signed in now opens
   on Create your account (`incursion:signed-in` in local storage, set on the first sign-in; links
   with a query such as an invitation or an error stay on Log in). The Log in card has a full-width
   "Create an account" button.
2. **Email must work before anyone else joins.** Instance admins see "Email isn't set up:
   invitations and password resets can't be sent" on Home, with Connect Gmail, until
   `/api/admin/safety-nets` reports email as ready. The owner still connects Gmail once.
3. **Google sign-in could say "expired".** Starting again while a sign-in is under way (a second
   click, a second tab) now reuses the first one's state instead of replacing it, for Google, GitHub
   and GitLab. The error page has "Try Google again" (or GitHub, GitLab) above Back to sign-in.
4. **The Create workspace button stayed grey.** "How many people" now starts on "Just myself", so
   the button is ready once there is a name, and Enter submits.
5. **The app never asked for a name.** Create your account has an optional "Your name"; Google,
   GitHub and GitLab sign-ins already used the provider's name.
6. **Invited people who don't use the link.** Invitations are joined at every sign-in once the
   address is proved (email link, Google, GitHub or GitLab), and a new account opens in its first
   workspace, so an invited person lands in the workspace they were invited to. Someone who signs up
   with a password and without the link does not join, since nobody checked the address is theirs:
   the invitation waits until they sign in by one of those, or an admin invites them again, which
   adds them at once.
7. **Two logo screens in a row.** Signing out no longer resets the intro: the full 4-second version
   plays once per browser, the short one after that.
8. **The first Home was empty, with a tour on top.** With no projects, Home shows "Create your
   first project" and "Try a practice project" in place of the empty panels, and tours wait until
   the workspace has a project.

## How to check each step

- Walk through a new account on the local app (`pnpm --filter=edge dev:local`, then sign out
  and clear site storage) and on preview, never on production: the first account on a server
  becomes its admin.
- Add a test for each rule above (default tab, required fields, invitations on Create
  workspace) next to the component it changes.
