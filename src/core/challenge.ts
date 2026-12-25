export type ChallengeReason = 'cf-mitigated' | 'status' | 'challenge-text';

export interface ChallengeVerdict {
  blocked: boolean;
  reason?: ChallengeReason;
}

const CHALLENGE_TEXT_PATTERN =
  /just a moment\.\.\.|attention required|cf-chl-|challenge-platform|enable javascript and cookies to continue|checking your browser before accessing/i;

const MAX_BODY_SCAN = 60_000;

/**
 * Deteksi blokir/anti-bot dari Cloudflare atau WAF lain.
 * - 403 dianggap blokir
 * - header cf-mitigated menandakan challenge aktif
 * - halaman HTML challenge ("Just a moment...", "Attention Required")
 * - 503 tanpa indikasi challenge dianggap gangguan sementara (retryable)
 */
export function detectChallenge(status: number, headers: Headers, bodyText?: string): ChallengeVerdict {
  if (headers.get('cf-mitigated')) {
    return { blocked: true, reason: 'cf-mitigated' };
  }

  if (status === 403) {
    return { blocked: true, reason: 'status' };
  }

  if (bodyText) {
    const sample = bodyText.length > MAX_BODY_SCAN ? bodyText.slice(0, MAX_BODY_SCAN) : bodyText;
    if (CHALLENGE_TEXT_PATTERN.test(sample)) {
      return { blocked: true, reason: 'challenge-text' };
    }
  }

  return { blocked: false };
}
