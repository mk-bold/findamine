import { androidAssetLinks } from "@/lib/native/android-app-links";

/** Android asks for this file to let the app open invite links (see that module). */
export function GET(): Response {
  const links = androidAssetLinks(process.env.ANDROID_APP_CERT_SHA256);
  if (!links) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(links, { headers: { "Cache-Control": "public, max-age=3600" } });
}
