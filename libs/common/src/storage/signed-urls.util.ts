// GAP FIX: three list endpoints (billing-service's getPaymentProofs,
// booking.service.ts's listWaivers, qr-tracking.service.ts's
// listLiveUpdatesForPet) each generated one Storage signed URL per row via
// Promise.all(rows.map(async row => ...createSignedUrl(row.path)...)) --
// still one real network round trip per row even though they run
// concurrently, not one call for the whole page. Confirmed live as the
// root cause of the Payment History queue's ~30s load at page_size 200
// (200 individual createSignedUrl calls). Supabase's own createSignedUrls
// (plural) does the exact same signing in one call for the whole batch --
// this wraps it as a path -> signedUrl map so each call site's own
// row-enrichment loop barely changes shape.
export async function createSignedUrlMap(
  storageClient: any,
  bucket: string,
  paths: string[],
  expiresIn: number,
): Promise<Map<string, string | null>> {
  const uniquePaths = [...new Set(paths.filter(Boolean))];
  if (uniquePaths.length === 0) return new Map();

  const { data, error } = await storageClient
    .from(bucket)
    .createSignedUrls(uniquePaths, expiresIn);
  if (error || !data) return new Map(uniquePaths.map((p) => [p, null]));

  return new Map(
    data.map((entry: any) => [
      entry.path,
      entry.error ? null : entry.signedUrl || null,
    ]),
  );
}
