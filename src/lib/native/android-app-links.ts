/**
 * Android App Links: with the Android app installed, group invite links
 * (/join/<code>) open in the app. The app claims them in AndroidManifest.xml,
 * and Android believes it only if the site names the app's signing certificate
 * in /.well-known/assetlinks.json. Until both are in place links open in the
 * browser, which works too.
 *
 * The fingerprint is the SHA-256 of the Play app signing key (Play Console >
 * App integrity), which is not the upload key. It is public, but it is set per
 * deployment as ANDROID_APP_CERT_SHA256 because Google holds the key; several
 * can be given, separated by commas.
 */

import { IOS_BUNDLE_ID } from "./universal-links";

/** The same id on both platforms (android/app/build.gradle applicationId). */
const ANDROID_PACKAGE = IOS_BUNDLE_ID;
const FINGERPRINT_RE = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

interface AssetLink {
  relation: string[];
  target: { namespace: "android_app"; package_name: string; sha256_cert_fingerprints: string[] };
}

/** The file's contents, or null while no valid fingerprint is configured. */
export function androidAssetLinks(configured: string | undefined): AssetLink[] | null {
  const fingerprints = (configured ?? "")
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter((value) => FINGERPRINT_RE.test(value));
  if (fingerprints.length === 0) return null;
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}
