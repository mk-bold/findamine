import type { Metadata } from "next";

// Metadata-only layout: gives this section its own <title> (the pages below
// are client components and cannot export metadata themselves).
export const metadata: Metadata = {
  title: "Browse by Standard",
  alternates: { canonical: "https://findamine.app/browse/standards" },
};

export default function BrowseStandardsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
