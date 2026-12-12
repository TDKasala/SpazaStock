# SpazaStock for Android

`android/` is a Trusted Web Activity (TWA): a small Android app, package
`za.co.kasalatechnologies.spazastock`, that opens https://spazastock.kasalatechnologies.co.za full screen
in Chrome. Every website deploy updates the app; only icon, name or colour changes need a new
Play upload. Web Push alerts show as SpazaStock app notifications.

## Builds

`.github/workflows/android.yml` runs on every push that touches `android/` (or by hand from the
Actions tab):

- `spazastock-debug-apk`: install on a phone to test (allow "install unknown apps").
- `spazastock-release-aab`: the signed bundle for Google Play, only once the secrets below exist.

The version code is the number of minutes since 2026-01-01, so every build is higher than the last and can be uploaded.

## One-time setup

1. **Upload key** (on your own computer, keep the file and passwords safe and private):
   ```sh
   keytool -genkeypair -v -keystore spazastock-upload.jks -alias upload \
     -keyalg RSA -keysize 2048 -validity 10000
   base64 -w0 spazastock-upload.jks   # macOS: base64 -i spazastock-upload.jks
   ```
2. **GitHub secrets** (repo Settings > Secrets and variables > Actions):
   `ANDROID_KEYSTORE_BASE64` (the base64 output), `ANDROID_KEYSTORE_PASSWORD`,
   `ANDROID_KEY_ALIAS` (`upload`), `ANDROID_KEY_PASSWORD`. Re-run the Android workflow.
3. **Google Play Console**: create the app, upload `app-release.aab` to Internal testing, and accept
   Play App Signing.
4. **Verify the site**: Play Console > Test and release > App integrity > App signing, copy the
   *App signing key* SHA-256 fingerprint into `public/.well-known/assetlinks.json` (replacing
   `REPLACE_WITH_PLAY_APP_SIGNING_SHA256`; add the upload key's fingerprint too if you sideload
   release builds) and deploy. Check it at
   https://spazastock.kasalatechnologies.co.za/.well-known/assetlinks.json.
   Until it matches, the app works but shows a thin address bar at the top.

## Changing things

- Site address: `siteHost` in `android/app/build.gradle.kts` (and `assetlinks.json` on that host).
- Colours: `android/app/src/main/res/values/colors.xml`.
- Icons: generated from `public/icon.svg` into `android/app/src/main/res/mipmap-*` and `drawable-*`.

## Publishing from GitHub (Play publish workflow)

`.github/workflows/play-publish.yml` uploads to Google Play with a service account, so nobody
needs your Google password. Run it from **Actions > Play publish > Run workflow**:

- **upload_bundle**: builds a signed bundle and uploads it to the chosen track.
- **update_listing**: replaces the store listing texts (`play-store/listing/*.txt`), icon, feature
  graphic and screenshots (`play-store/screenshot-*`, `tablet7-*`, `tablet10-*`) for the chosen language.

Policy forms (privacy policy, data safety, content rating, app access, target audience) and
foldable screenshots can only be filled in Play Console.

One-time setup:
1. Google Cloud Console (console.cloud.google.com): create or pick a project, enable the
   **Google Play Android Developer API**, then **IAM & Admin > Service accounts > Create**.
   Open it, **Keys > Add key > JSON**, and download the file.
2. Play Console: **Users and permissions > Invite new users**, paste the service account's email,
   **App permissions > SpazaStock**, and allow releasing to testing tracks, production, and
   managing the store presence. Send the invite (it is accepted automatically).
3. GitHub: add the whole JSON file's contents as the secret `PLAY_SERVICE_ACCOUNT_JSON`.
   Delete the downloaded file afterwards.
