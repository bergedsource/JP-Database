import { Figtree } from "next/font/google";
import { createServiceClient } from "@/lib/supabase/service";
import { jpInfo, publicMembers, publicSettings } from "@/lib/public-data";
import MemberPortal from "./_member/MemberPortal";
import "./_member/member.css";

// Self-hosted by next/font so the CSP's font-src 'self' allows it.
const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"], weight: ["400", "600", "700"] });

// Rebuilt at most every 5 minutes, so phones get the page with the JP info, names and
// pay links already in it instead of empty boxes that fill in later. Only the
// curated public_* views are read (same data the public /api routes serve).
// 5 min: each rebuild reads the database, and Nano's disk IO budget is tiny.
export const revalidate = 300;

export default async function Page() {
  let info = null, settings = null, members = null;
  try {
    const service = createServiceClient();
    [info, settings, members] = await Promise.all([jpInfo(service), publicSettings(service), publicMembers(service)]);
  } catch {
    // The page still works: MemberPortal fetches anything missing in the browser.
  }
  return (
    <div className={`member-portal ${figtree.variable}`}>
      <MemberPortal initialInfo={info} initialSettings={settings} initialMembers={members} />
    </div>
  );
}
