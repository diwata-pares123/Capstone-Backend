import { mapPhotoAiStatus, shouldNotifyFlagged } from './photo-ai-status';

describe('mapPhotoAiStatus', () => {
  it('returns needs_review when observed is cannot_determine, regardless of match/confidence', () => {
    expect(
      mapPhotoAiStatus({
        match: true,
        confidence: 0.99,
        observed: 'cannot_determine',
      }),
    ).toBe('needs_review');
    expect(
      mapPhotoAiStatus({
        match: false,
        confidence: 0.01,
        observed: 'cannot_determine',
      }),
    ).toBe('needs_review');
  });

  it('returns passed at the exact 0.80 boundary when it matches', () => {
    expect(
      mapPhotoAiStatus({
        match: true,
        confidence: 0.8,
        observed: 'a dog playing',
      }),
    ).toBe('passed');
  });

  it('returns needs_review just below the 0.80 boundary when it matches', () => {
    expect(
      mapPhotoAiStatus({
        match: true,
        confidence: 0.79,
        observed: 'a dog playing',
      }),
    ).toBe('needs_review');
  });

  it('returns flagged at the exact 0.50 boundary and above when confidence is below it', () => {
    expect(
      mapPhotoAiStatus({
        match: true,
        confidence: 0.5,
        observed: 'a dog playing',
      }),
    ).toBe('needs_review');
    expect(
      mapPhotoAiStatus({
        match: true,
        confidence: 0.49,
        observed: 'a dog playing',
      }),
    ).toBe('flagged');
    expect(
      mapPhotoAiStatus({
        match: false,
        confidence: 0.49,
        observed: 'an empty room',
      }),
    ).toBe('flagged');
  });

  it('returns needs_review for the middle band [0.50, 0.80) regardless of match', () => {
    expect(
      mapPhotoAiStatus({
        match: true,
        confidence: 0.65,
        observed: 'a dog playing',
      }),
    ).toBe('needs_review');
    expect(
      mapPhotoAiStatus({
        match: false,
        confidence: 0.65,
        observed: 'an empty room',
      }),
    ).toBe('needs_review');
    expect(
      mapPhotoAiStatus({
        match: false,
        confidence: 0.79,
        observed: 'an empty room',
      }),
    ).toBe('needs_review');
  });

  it('returns flagged for a high-confidence mismatch', () => {
    expect(
      mapPhotoAiStatus({
        match: false,
        confidence: 0.8,
        observed: 'an empty room',
      }),
    ).toBe('flagged');
    expect(
      mapPhotoAiStatus({
        match: false,
        confidence: 1.0,
        observed: 'a cat, not a dog',
      }),
    ).toBe('flagged');
  });

  it('returns passed only when both match and confidence >= 0.80 are true', () => {
    expect(
      mapPhotoAiStatus({ match: false, confidence: 0.95, observed: 'a cat' }),
    ).not.toBe('passed');
  });
});

describe('shouldNotifyFlagged', () => {
  it('notifies only when status is flagged AND mode is on', () => {
    expect(shouldNotifyFlagged('flagged', 'on')).toBe(true);
  });

  it('never notifies in shadow mode, even when flagged', () => {
    expect(shouldNotifyFlagged('flagged', 'shadow')).toBe(false);
  });

  it('never notifies for non-flagged statuses, even when mode is on', () => {
    expect(shouldNotifyFlagged('passed', 'on')).toBe(false);
    expect(shouldNotifyFlagged('needs_review', 'on')).toBe(false);
    expect(shouldNotifyFlagged('unchecked', 'on')).toBe(false);
  });
});
