import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pageSource = readFileSync(new URL('../page.tsx', import.meta.url), 'utf8');

describe('customer wallet withdrawal form and polling', () => {
  it('uses the regular site font for wallet form balances', () => {
    expect(pageSource.match(/className="font-sans">\{formatMYR\(/g) ?? []).toHaveLength(3);
    expect(pageSource).not.toContain('className="font-mono">{formatMYR(');
  });

  it('refreshes wallet buckets while a payout is awaiting provider settlement', () => {
    expect(pageSource).toContain('refreshWalletState');
    expect(pageSource).toContain('startSettlementPolling');
    expect(pageSource).toContain('isSettlementPending(withdrawal.status)');
    expect(pageSource).not.toContain('setInterval');
  });
});
