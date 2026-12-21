# DukaanKhata Android app (PWA wrapper)

This folder builds a Trusted Web Activity that opens https://www.dukaankhata.app.

## Outputs

After a successful build:

- Sideload APK: `android/app-release-signed.apk`
- Play Store AAB: `android/app-release-bundle.aab`

## Share an install link this week

1. Deploy the site so `https://www.dukaankhata.app/.well-known/assetlinks.json` is live (removes the Chrome URL bar).
2. Host `app-release-signed.apk` (Drive, WhatsApp, or your own URL).
3. On the phone: allow Install unknown apps for that source, then open the APK.

Rebuild later:

```bash
./scripts/build-android-twa.sh
```

The upload keystore and passwords live in `android/.secrets/` and `android/dukaankhata-upload.keystore`. Keep a backup. Losing them blocks Play Store updates.

## Upload to Google Play

1. Create a Google Play Developer account.
2. Play Console → Create app → DukaanKhata.
3. Production or Internal testing → Create new release → upload `app-release-bundle.aab`.
4. After Play App Signing is enabled, copy Google’s **App signing key certificate** SHA-256 into `public/.well-known/assetlinks.json` (keep the upload-key fingerprint too) and deploy.
5. Complete store listing, content rating, and privacy policy, then submit for review.

Play Console cannot be submitted from this machine without your developer login.
