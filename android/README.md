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

**Keep `enableSiteSettingsShortcut: true`** in twa-manifest.json. androidbrowserhelper 2.8.0 switches its
ManageDataLauncherActivity on at every launch; with the shortcut off Bubblewrap leaves that activity out of the manifest and
the app crashed on every open ("Zombie Plague keeps stopping", 1.0.0, fixed in 1.0.1 on 2026-12-13).

`bubblewrap build` stops to ask about regenerating the project when twa-manifest.json changed: run it in a terminal, or
build with `./gradlew assembleRelease`, then `zipalign -p -f 4` and `apksigner sign --ks ~/.zplague/zplague-android.jks
--ks-key-alias zplague` (build-tools 36) into app-release-signed.apk. Before publishing, install it on a phone
(`adb install -r`) and open it: `adb logcat -b crash` must stay empty.

(Bubblewrap reads its JDK 17 and Android SDK paths from ~/.bubblewrap/config.json; the SDK needs a `tools` link to
`cmdline-tools/latest`.)
