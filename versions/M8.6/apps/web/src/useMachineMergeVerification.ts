import { useEffect, type Dispatch, type SetStateAction } from "react";
import { reconcileMachineMerge } from "./mergeReconcile";
import type { ConfirmationState } from "./confirmation";
import type { useSigilsConnection } from "./websocket/useSigilsConnection";

type SigilsConnection = ReturnType<typeof useSigilsConnection>;

type Args = {
  connection: SigilsConnection;
  confirmation: ConfirmationState | null;
  setConfirmation: Dispatch<SetStateAction<ConfirmationState | null>>;
  /** Called only when a terminal, trustworthy outcome closes the confirmation. */
  onMergeResolved: (completed: ConfirmationState) => void;
};

/**
 * App-level request/verification state machine for MachineMerge (RFC §6.3.6/§6.3.7).
 *
 * - Every request consumes its own terminal result (requestResults[reqId]), never a
 *   single shared "lastResult" slot, so a read aborted by disconnect cannot be
 *   silently forgotten (AUD-01).
 * - Verification classifies the snapshot bound to that FactoryGet response, not the
 *   live, drift-prone connection.factory (AUD-03).
 * - Unknown outcomes (aborted / timed out / failed / missing snapshot / coverage
 *   failure) always stay unresolved: no success or not_applied is claimed, and the
 *   write freeze is never released by closing the modal.
 */
export function useMachineMergeVerification({ connection, confirmation, setConfirmation, onMergeResolved }: Args): void {
  const { requestResults, sessionCode, sendRequest, markStale } = connection;

  const failVerification = (verifyReqId: string, message: string) => {
    markStale("机器合并结果未知，等待人工核对");
    setConfirmation(current => current && current.verifyReqId === verifyReqId
      ? { ...current, submitting: false, verifying: false, verifyReqId: undefined, mergeOutcomeUnknown: true, error: message }
      : current);
  };

  // 1) Consume the terminal result of the original (possibly lost) write request.
  useEffect(() => {
    if (!confirmation?.reqId) return;
    const result = requestResults[confirmation.reqId];
    if (!result) return;
    if (result.ok) {
      onMergeResolved(confirmation);
      return;
    }
    if (result.aborted && confirmation.kind === "machine-merge") {
      // A reconnect snapshot clears stale, but is not evidence for this request.
      markStale("机器合并结果未知，等待人工核对");
      setConfirmation(current => current && current.reqId === result.reqId ? {
        ...current, reqId: undefined, submitting: false, mergeOutcomeUnknown: true,
        error: "连接中断，机器合并结果未知。请求不会自动重发。",
      } : current);
      return;
    }
    if (result.timedOut && confirmation.kind === "machine-merge") {
      // Response may have been lost: never resend the merge. Ask for a snapshot and
      // decide from that request's own bound snapshot instead.
      setConfirmation(current => current && current.reqId === result.reqId
        ? { ...current, reqId: undefined, submitting: true, verifying: true, verifyReqId: undefined, error: "结果未知，正在向 CC 核实…" }
        : current);
      try {
        const { beforeFactory, mergeRequest } = confirmation;
        const verifyReqId = sendRequest({ type: "FactoryGet" }, snapshot =>
          beforeFactory && mergeRequest
            ? reconcileMachineMerge(beforeFactory, mergeRequest, snapshot)
            : { outcome: "unresolved", reason: "缺少合并前快照或请求" });
        setConfirmation(current => current && current.verifying ? { ...current, verifyReqId } : current);
      } catch (syncError) {
        markStale("机器合并结果未知，等待人工核对");
        setConfirmation(current => current ? {
          ...current,
          submitting: false,
          verifying: false,
          mergeOutcomeUnknown: true,
          error: syncError instanceof Error ? syncError.message : "无法向游戏端核实结果。",
        } : current);
      }
      return;
    }
    setConfirmation(current => current && current.reqId === result.reqId
      ? { ...current, reqId: undefined, submitting: false, error: result.message || "游戏端拒绝了请求。" }
      : current);
  }, [confirmation, requestResults, sendRequest, setConfirmation, onMergeResolved, markStale]);

  // 2) Verify a timed-out merge against the snapshot bound to the verification request.
  useEffect(() => {
    if (!confirmation?.verifying || !confirmation.verifyReqId) return;
    const verifyReqId = confirmation.verifyReqId;
    const result = requestResults[verifyReqId];
    if (!result) return;
    // A result from an older session can never be evidence for the current dialog.
    if (result.sessionCode !== undefined && result.sessionCode !== sessionCode) {
      failVerification(verifyReqId, "核实失败：会话已切换，旧的核实结果已失效；请重新同步工厂后人工核对。");
      return;
    }
    if (result.aborted) {
      failVerification(verifyReqId, "核实失败：连接中断，结果未知；请重新同步工厂后人工核对。");
      return;
    }
    if (result.timedOut) {
      failVerification(verifyReqId, "核实失败：工厂快照请求超时，结果未知；请重新同步工厂后人工核对。");
      return;
    }
    if (!result.ok) {
      failVerification(verifyReqId, result.message || "核实失败：无法取得当前工厂快照。");
      return;
    }
    if (!confirmation.beforeFactory || !confirmation.mergeRequest) {
      failVerification(verifyReqId, "无法核实：缺少请求前的可信工厂快照。请重新同步工厂后人工核对。");
      return;
    }
    if (!result.snapshot) {
      failVerification(verifyReqId, "核实失败：快照响应缺少已校验快照；结果未知，请重新同步工厂后人工核对。");
      return;
    }
    if (result.coverageOk === false) {
      failVerification(verifyReqId, "核实失败：工厂快照未能覆盖后续写入；结果未知，请重新同步工厂后人工核对。");
      return;
    }
    const reconciliation = result.mergeCheck;
    if (!reconciliation) {
      failVerification(verifyReqId, "缺少快照比对结果，请人工核对。");
      return;
    }
    if (reconciliation.outcome === "success") {
      onMergeResolved(confirmation);
      return;
    }
    if (reconciliation.outcome === "not_applied") {
      setConfirmation(current => current && current.verifyReqId === verifyReqId ? {
        ...current, submitting: false, verifying: false, verifyReqId: undefined,
        error: "已核实：受影响部分当前与请求前一致。请核对后选择重新尝试或取消。",
      } : current);
      return;
    }
    // unresolved: freeze writes and ask for a manual check (RFC §6.4 step 4).
    markStale("机器合并结果无法判定，等待人工核对");
    setConfirmation(current => current && current.verifyReqId === verifyReqId ? {
      ...current, submitting: false, verifying: false, verifyReqId: undefined,
      mergeOutcomeUnknown: true,
      error: `无法判定合并是否执行（${reconciliation.reason}）。写入已冻结，请重新同步工厂并人工核对后再操作。`,
    } : current);
  }, [confirmation, requestResults, sessionCode, setConfirmation, onMergeResolved, markStale]);
}
