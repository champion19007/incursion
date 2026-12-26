# Push notifications

New inbox notifications can reach a phone or desktop while Incursion is closed. People turn this on
for each browser in Settings > Notifications. The code is in `apps/edge/src/auth/push.ts` (server) and
`apps/web/public/sw.js` (what the browser shows).

It is off, and the switch is hidden, until the server has a pair of VAPID keys. They tell the browser
makers' push services which server a message comes from.

## Make and set the keys

This prints both settings. It works in PowerShell and bash:

```sh
node -e "const{x,y,d}=require('crypto').generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey.export({format:'jwk'});console.log('VAPID_PUBLIC_KEY='+Buffer.concat([Buffer.from([4]),Buffer.from(x,'base64url'),Buffer.from(y,'base64url')]).toString('base64url')+'\nVAPID_PRIVATE_KEY='+d)"
```

On a server with Docker but without Node.js, put `docker run --rm node:22-alpine` in front of it.

- **Docker:** put the two lines in `/opt/incursion/.env`, then run `incursion restart`.
- **Kubernetes:** add both under `secrets` in the chart's values, or to the Secret you manage.
- **Cloudflare:** run each of these and paste the value (without the name) when asked:

  ```sh
  pnpm --filter=edge exec wrangler secret put VAPID_PUBLIC_KEY --env production
  pnpm --filter=edge exec wrangler secret put VAPID_PRIVATE_KEY --env production
  ```

- **Local dev:** `pnpm --filter=edge dev:local` adds a pair to `apps/edge/.dev.vars`.

Keep the private key secret, and keep the pair: a browser's subscription only works with the keys it was
made with. After a change, everyone has to turn push off and on again.

## What the server needs

- **An https address** in `APP_ORIGIN`. Browsers do not offer push on plain http (except on localhost).
- **Outgoing https** to the push services of the browser makers, such as `fcm.googleapis.com`,
  `updates.push.services.mozilla.com`, `*.notify.windows.com` and `web.push.apple.com`.

## On an iPhone or iPad

Push needs iOS or iPadOS 16.4 or later, and only works for a site added to the Home Screen: tap Share,
then Add to Home Screen, and keep Open as Web App on. Open Incursion from its icon, sign in there, and
turn push on in Settings > Notifications. The settings page says this too.

## Who gets what

- A push is sent when an inbox notification is created, to every browser where that person turned push on.
- The choices under Settings > Notifications apply to push as they do to email. Intake requests and
  messages from automations have no choice there, so they are always pushed.
- Several notifications from one change (for example a bulk edit) come as one message.
- Messages are encrypted for the one browser they go to; the push service cannot read them. It keeps a
  message for up to a day when the device is offline.
- Signing out, ending a session, deleting the account, or the push service reporting that the
  subscription is gone all remove it. A session lasts 30 days; after signing in again, turn push on again.
- A message that could not be delivered is not sent again. The notification is still in the inbox.
