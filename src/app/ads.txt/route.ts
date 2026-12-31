export async function GET() {
  const pubId = (
    process.env.ADSENSE_PUBLISHER_ID ||
    process.env.NEXT_PUBLIC_ADSENSE_PUBLISHER_ID ||
    ""
  ).trim();

  const lines = [
    "OWNERDOMAIN=findamine.app",
    "CONTACT=support@findamine.app",
  ];
  if (pubId) {
    const normalized = pubId.startsWith("ca-") ? pubId.slice(3) : pubId;
    lines.push(`google.com, ${normalized}, DIRECT, f08c47fec0942fa0`);
  }

  return new Response(`${lines.join("\n")}\n`, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
