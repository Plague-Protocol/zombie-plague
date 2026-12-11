# Android app (Trusted Web Activity)

The APK opens www.zplague.xyz full screen. It holds no game code: every deploy updates the app. It is offered as a direct
download at /download/ZombiePlague.apk (web/public/download), not on Google Play.

- Package: `xyz.zplague.app`. Its signing key's SHA-256 is in web/public/.well-known/assetlinks.json, which lets the app hide
  the browser bar. Without it the app still opens, but with a URL bar.
- The signing key is **not** in the repo: `~/.zplague/zplague-android.jks`, with its password in
  `~/.zplague/android-keystore.txt`. Keep a backup of both. A lost key means the app can never be updated in place (players
  would have to uninstall and install a new one).

Rebuild (needed only when the name, icon, colours or package change; bump appVersionCode and appVersionName in twa-manifest.json):

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
PW=$(sed -n 's/^password (store and key): //p' ~/.zplague/android-keystore.txt)
cd android && npx @bubblewrap/cli update --skipVersionUpgrade
BUBBLEWRAP_KEYSTORE_PASSWORD="$PW" BUBBLEWRAP_KEY_PASSWORD="$PW" npx @bubblewrap/cli build --skipPwaValidation
cp app-release-signed.apk ../web/public/download/ZombiePlague.apk
```

(Bubblewrap reads its JDK 17 and Android SDK paths from ~/.bubblewrap/config.json; the SDK needs a `tools` link to
`cmdline-tools/latest`.)
