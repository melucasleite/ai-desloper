import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { claimReport } from "@/lib/db/reports";
import { createClient, hasSupabase } from "@/lib/supabase/server";
import { hasSupabaseAuth } from "@/lib/supabase/env";
import {
  PENDING_CLAIM_COOKIE,
  decodePendingClaim,
  safeNextPath,
} from "@/lib/supabase/pending-claim";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"));
  const failed = (message: string) =>
    NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(message)}&next=${encodeURIComponent(next)}`,
    );

  if (!hasSupabaseAuth()) return NextResponse.redirect(`${origin}/`);

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return failed("Please sign in again.");
  const cookieStore = await cookies();
  const pending = decodePendingClaim(
    cookieStore.get(PENDING_CLAIM_COOKIE)?.value,
  );
  if (pending && hasSupabase()) {
    const { data } = await supabase.auth.getClaims();
    if (data?.claims?.sub) {
      await claimReport(pending.reportId, pending.claimToken, data.claims.sub);
    }
  }
  if (pending) cookieStore.delete(PENDING_CLAIM_COOKIE);

  return NextResponse.redirect(`${origin}${next}`);
}
