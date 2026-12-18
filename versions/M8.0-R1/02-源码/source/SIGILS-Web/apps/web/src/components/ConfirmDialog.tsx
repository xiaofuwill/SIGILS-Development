import { useEffect, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

export type ConfirmDialogOption = { value: string; label: string };
export type ConfirmDialogProps = {
  title: string;
  summary: string;
  details: string[];
  confirmLabel: string;
  disabledReason: string | null;
  submitting: boolean;
  /** 独立控制取消/ESC/背景关闭；核实等待期允许退出模态但保持写冻结。默认跟随 submitting。 */
  cancelDisabled?: boolean;
  error: string;
  options?: ConfirmDialogOption[];
  selectedOption?: string;
  onOptionChange?: (value: string) => void;
  onAccept: () => void;
  onCancel: () => void;
};

export function ConfirmDialog(props: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelBlocked = props.cancelDisabled ?? props.submitting;

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => previousFocusRef.current?.focus();
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!cancelBlocked) props.onCancel();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault(); last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first?.focus();
    }
  }

  const content = <div className="confirm-backdrop" onMouseDown={event => {
    if (event.target === event.currentTarget && !cancelBlocked) props.onCancel();
  }}>
    <div ref={dialogRef} className="confirm-dialog" role="dialog" aria-modal="true"
      aria-labelledby="sigils-confirm-title" aria-describedby="sigils-confirm-summary"
      data-testid="sigils-confirm" onKeyDown={handleKeyDown}>
      <h2 id="sigils-confirm-title">{props.title}</h2>
      <p id="sigils-confirm-summary">{props.summary}</p>
      {props.options && <label className="confirm-target">
        <span>合并目标</span>
        <select value={props.selectedOption ?? ""} onChange={event => props.onOptionChange?.(event.target.value)} disabled={props.submitting}>
          {props.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>}
      {props.details.length > 0 && <ul className="confirm-facts">{props.details.map((detail, index) => <li key={index}>{detail}</li>)}</ul>}
      {props.disabledReason && <p className="confirm-disabled" role="status">{props.disabledReason}</p>}
      {props.error && <p className="error" role="alert">{props.error}</p>}
      <div className="confirm-actions">
        <button ref={cancelRef} className="secondary-button" onClick={props.onCancel} disabled={cancelBlocked}>取消</button>
        <button className="danger-button" onClick={props.onAccept}
          disabled={props.submitting || Boolean(props.disabledReason) || (Boolean(props.options) && !props.selectedOption)}>
          {props.submitting ? "等待游戏端确认…" : props.confirmLabel}
        </button>
      </div>
    </div>
  </div>;

  return typeof document === "undefined" ? content : createPortal(content, document.body);
}
