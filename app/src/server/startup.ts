import type { KnownIssueConfigEntry, Thresholds } from '@/domain/types';
import { loadKnownIssues, loadThresholds } from './config';
import { getEnv } from './env';
import { loadProductCards, type ProductCard } from './kb';
import { loadPolicies, type Policies } from './policies';

interface ServerState {
  thresholds: Thresholds;
  knownIssues: KnownIssueConfigEntry[];
  cards: Map<number, ProductCard>;
  policies: Policies;
}

let state: ServerState | null = null;

/**
 * Startup checks (run by src/instrumentation.ts): loads config, product cards and policies once
 * and caches them. Throws a named error (ConfigError, KbConfigError, PolicyError, EnvError) on failure.
 */
export function initServer(): void {
  if (state) return;
  const env = getEnv();
  const thresholds = loadThresholds();
  const knownIssues = loadKnownIssues();
  const cards = loadProductCards(env.KB_DIR, knownIssues);
  const policies = loadPolicies(env.POLICIES_DIR);
  state = { thresholds, knownIssues, cards, policies };
}

function ready(): ServerState {
  initServer();
  return state as ServerState;
}

export const getProductCards = (): Map<number, ProductCard> => ready().cards;
export const getPolicies = (): Policies => ready().policies;
export const getThresholds = (): Thresholds => ready().thresholds;
export const getKnownIssues = (): KnownIssueConfigEntry[] => ready().knownIssues;

/** Test helper: forget the cached startup state. */
export function resetServerCache(): void {
  state = null;
}
