# Incursion for Android

The Incursion website as an Android app. It opens the site in the phone's Chrome through a
[Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity), so signing in works as it does on
the web. There is no app code here, only configuration: every screen comes from `apps/web`.

## Build it

You need Android Studio, which brings its own Java, and Android SDK 36. Open this folder in Android Studio and run it, or
use a terminal with `JAVA_HOME` set to Android Studio's `jbr` folder and `ANDROID_HOME` set to the SDK folder:

```bash
./gradlew assembleDebug
```

The app is then in `app/build/outputs/apk/debug/app-debug.apk`.

It opens our cloud. For your own server, give its address:

```bash
./gradlew assembleDebug -PsiteUrl=https://incursion.example.com
```

To try it against a local server (`pnpm --filter=edge dev:local`), build with `-PsiteUrl=http://127.0.0.1:8787` and let the
phone or emulator reach this computer with `adb reverse tcp:8787 tcp:8787`.

## Before a release

Chrome shows its address bar above the app, and links to the site open in the browser, until the website confirms that the
app belongs to it. That needs the release signing key, which does not exist yet. Once it does, add
`apps/web/public/.well-known/assetlinks.json` with the app id `com.incursion.app` and the key's SHA-256 fingerprint
([format](https://developer.android.com/training/app-links/verify-android-applinks#web-assoc)).
