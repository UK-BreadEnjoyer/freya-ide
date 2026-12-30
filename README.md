# Freya IDE

JetBrains-style tablet IDE for Cameron's FREYA apps. Edit on the tablet,
build on GitHub.

- `web/index.html` — the IDE (CodeMirror bundled in `web/cm/`, works offline)
- `android/` — WebView shell (`com.cameron.freyaide`), encrypted token
  storage, in-app self-update from GitHub releases
- Push to `main` builds the APK via GitHub Actions and publishes a release
  when `versionName`/`versionCode` in `android/app/build.gradle` are bumped.

## Setup (one time, Cameron)
1. Signing secrets in repo Settings → Secrets and variables → Actions:
   `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`
   (same values as freya-ktv if you want one key for all FREYA apps).
2. In the app: Settings → GitHub token. Create a fine-grained token on
   GitHub with Contents + Actions read/write on the repos you want to edit,
   paste it into the app only (never in chat). It is stored encrypted
   with the Android Keystore.
