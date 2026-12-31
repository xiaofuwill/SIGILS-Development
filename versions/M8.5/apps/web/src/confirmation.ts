import type { Factory } from "../../../packages/factory-model/src/index";

/** Pending editor confirmation (delete / merge / peripheral operations). */
export type ConfirmationState = {
  kind: "machine-delete" | "group-delete" | "group-merge" | "machine-merge" | "peripheral-delete";
  title: string;
  summary: string;
  details: string[];
  confirmLabel: string;
  sourceId?: string;
  periphId?: string;
  targetId?: string;
  targetOptions?: { value: string; label: string }[];
  planFingerprint?: string;
  reqId?: string | undefined;
  submitting?: boolean | undefined;
  error?: string | undefined;
  /** Machine merge: groups that must end up on the target once CC confirms. */
  movedGroups?: string[];
  /** Machine merge: trusted before snapshot captured when the request was sent. */
  beforeFactory?: Factory | undefined;
  /** Machine merge: the exact request sent, used to derive expectedAfter. */
  mergeRequest?: { sourceMachineId: string; targetMachineId: string } | undefined;
  /** Machine merge: reqId of the FactoryGet issued to verify a timed-out merge. */
  verifyReqId?: string | undefined;
  /** Machine merge: a timeout happened, so the outcome must be verified. */
  verifying?: boolean | undefined;
  /** Reconnect can refresh the factory without resolving this particular merge. */
  mergeOutcomeUnknown?: boolean;
};

export function confirmationDisabledReason(
  confirmation: ConfirmationState | null,
  isLive: boolean,
  connection: { stale: boolean; mutationPending: boolean },
): string | null {
  if (confirmation?.mergeOutcomeUnknown) return "此确认已失效。请取消并核对工厂状态，如仍需合并请重新选择机器。";
  if (!isLive) return "未连接到实时会话，无法执行修改。";
  if (connection.stale) return "页面数据已过期，请先重新同步工厂。";
  if (connection.mutationPending && !confirmation?.submitting) return "上一次修改尚未确认，请稍候。";
  return confirmation?.submitting ? "正在等待游戏端确认，结果返回前不会重复提交。" : null;
}
