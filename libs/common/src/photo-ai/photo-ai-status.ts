// Pure status-band mapping for the Live Update photo AI check. No I/O, no
// Supabase, no RpcException -- just confidence/match -> status, so it's
// cheap to unit-test exhaustively (see libs/common/src/photo-ai/photo-ai-status.spec.ts).
// Lives in libs/common (not apps/qr-tracking) so its spec runs in the fast
// "api" jest project (no Docker/globalSetup required), same reasoning as
// signed-urls.util.ts's own placement here.
//
// Bands, in priority order:
//   1. observed === 'cannot_determine'        -> needs_review (overrides everything else)
//   2. match && confidence >= 0.80             -> passed
//   3. confidence < 0.50                       -> flagged (low-confidence output is treated as
//                                                  worth a human look, not trusted either way)
//   4. !match && confidence >= 0.80            -> flagged (high-confidence real mismatch)
//   5. everything else (confidence in [0.50, 0.80), not cannot_determine) -> needs_review
//
// Reconstructed from a partially-corrupted spec doc -- the literal source text
// for band 4 was cut off mid-sentence ("confidence < 0.50, or !match with in
// 'on')"). This is the only completion that doesn't directly contradict band 5
// (a literal "!match && confidence >= 0.50" would overlap [0.50, 0.80) with
// band 5 for every non-matching photo in that range). Flagged in the build
// report for confirmation -- change the >= 0.80 threshold below if that
// reading is wrong.
export type PhotoAiStatus = 'passed' | 'needs_review' | 'flagged' | 'unchecked';

export interface PhotoAiVerdictInput {
  match: boolean;
  confidence: number;
  observed: string;
}

export function mapPhotoAiStatus(input: PhotoAiVerdictInput): PhotoAiStatus {
  const { match, confidence, observed } = input;

  if (observed === 'cannot_determine') return 'needs_review';
  if (match && confidence >= 0.8) return 'passed';
  if (confidence < 0.5) return 'flagged';
  if (!match && confidence >= 0.8) return 'flagged';
  return 'needs_review';
}

// A flagged result only ever notifies when the business has switched the
// feature fully 'on' -- 'shadow' mode stores the same status but stays
// silent, per the feature's own "calibrate before it talks" design.
export function shouldNotifyFlagged(
  status: PhotoAiStatus,
  mode: string,
): boolean {
  return status === 'flagged' && mode === 'on';
}
