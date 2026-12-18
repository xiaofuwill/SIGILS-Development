/** All three peers require both policies, including after CC or editor reconnects. */
export const LOGISTICS_CAPABILITIES = { stockPolicy: 1, distributionPolicy: 1 } as const;

export function supportsLogistics(message: object): boolean {
  return 'stockPolicy' in message && message.stockPolicy === 1 &&
    'distributionPolicy' in message && message.distributionPolicy === 1;
}
