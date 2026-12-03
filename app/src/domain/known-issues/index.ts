import type { IssueWindow, KnownIssueClass } from '../types';

/** Inclusive bounds on ISO dates; no window (or an open bound) always matches. */
export function isInsideWindow(window: IssueWindow | undefined, purchaseDate: string): boolean {
  if (!window) return true;
  if (window.purchasedFrom && purchaseDate < window.purchasedFrom) return false;
  if (window.purchasedTo && purchaseDate > window.purchasedTo) return false;
  return true;
}

export function knownIssuePolicyRef(classification: KnownIssueClass): 'CMP-3' | 'CMP-4' | null {
  if (classification === 'qualifying') return 'CMP-3';
  if (classification === 'excluding') return 'CMP-4';
  return null;
}
