/** All three peers require all policies, including after CC or editor reconnects. */
export const LOGISTICS_CAPABILITIES = { stockPolicy: 1, distributionPolicy: 1, itemRules: 1, itemDistribution: 1 } as const;

export function supportsLogistics(message: object): boolean {
  return 'stockPolicy' in message && message.stockPolicy === 1 &&
    'distributionPolicy' in message && message.distributionPolicy === 1 &&
    'itemRules' in message && message.itemRules === 1 &&
    'itemDistribution' in message && message.itemDistribution === 1;
}

/** These writes must not reach a controller before its current snapshot is verified. */
export function writesPolicy(message: Record<string, unknown>): boolean {
  // Even a legacy deletion can dissolve a multi-item group. Never forward
  // a mutation (including an entire batch) based on a previous CC epoch.
  return typeof message.type === 'string' && /^(?:BatchRequest|MachineMerge|(?:Distribution|Pipe|Group|Machine|Periph)(?:Add|Edit|Del))$/.test(message.type);
}

export function requiresLogistics(message: Record<string, unknown>): boolean {
  return ['SessionCreate','SessionRejoin','SessionJoin','FactoryGet'].some(type => type === message.type) ||
    (message.type === 'ConfirmationResponse' && message.ok === true &&
      ['SessionCreate','SessionRejoin','SessionJoin','FactoryGet'].some(type => type === message.respondingTo));
}
