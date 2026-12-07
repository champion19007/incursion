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

## To fix next

1. **New visitors land on "Log in… Welcome back".** Someone who has never been here has to spot
   the small "Sign up" link in the corner. Fix: when this browser has never signed in, open on
   Create your account, and give the sign-in card a full-width "Create an account" button.
2. **Email must work before anyone else joins.** Invitations, magic links and password resets
   are sent through the connected Gmail account. On a fresh server nothing is connected, so these
   fail and the person never knows. Fix: (a) the owner connects Gmail once at
   `/api/auth/google/start?purpose=gmail`; (b) show instance admins a banner, "Email isn't set
   up: invitations and password resets can't be sent", until it is connected.
3. **Google sign-in can say "expired".** It happens when Google is clicked twice (the second
   click replaces the first one's code) or an old tab is finished. Fix: keep the last few codes
   instead of one, and give the error page a "Try Google again" button that starts sign-in
   again directly, beside "Back to sign-in".
4. **The Create workspace button stays grey with no reason.** It waits for "How many people
   will use this workspace?", a question new people don't expect to be required. Fix: default
   it to "Just myself" (or make it optional), and say what is missing under the button. Enter
   should submit the form from any field.
5. **The app never asks for a name.** Home greets people by the start of their email
   ("Evening, newbie"). Fix: ask "Your name" on Create your account (one field, optional), and
   use the Google, GitHub or GitLab name when signing in that way.
6. **Invited people who don't use the link make their own workspace.** If someone signs up
   directly after being invited, they get Create your workspace with no mention of the
   invitation. Fix: list pending invitations at the top of that page, "Join Acme instead", with
   creating a new workspace below.
7. **Two logo screens in a row.** The full 4-second intro plays on a first visit and again after
   every sign-out, and a loader shows between pages. Fix: play the full intro once per browser,
   never right after signing up or signing out; otherwise only the short version.
8. **The first Home is empty, with a tour on top.** Every panel says "Nothing here". Fix: when
   a workspace has no projects, Home's main panel becomes "Create your first project", with
   "Try a practice project" beside it (that already exists at the tour's last step). Start the
   tour after the first project exists.

## How to check each step

- Walk through a new account on the local app (`pnpm --filter=edge dev:local`, then sign out
  and clear site storage) and on preview, never on production: the first account on a server
  becomes its admin.
- Add a test for each rule above (default tab, required fields, invitations on Create
  workspace) next to the component it changes.
