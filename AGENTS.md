<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Outbound email sender

Every outbound email from this app (auth or transactional) must use `"Findamine" <no-reply@findamine.app>` as the sender, never Supabase's default sender or an unbranded address.
