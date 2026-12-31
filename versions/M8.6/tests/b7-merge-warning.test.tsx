// @vitest-environment jsdom
import React from 'react';
import { syntheticB7 } from './support/b7Synthetic';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { groupMergeWarning } from '../apps/web/src/groupMergeWarning';
import { ConfirmDialog } from '../apps/web/src/components/ConfirmDialog';
// This fixture is synthetic, matching the offline freeze verification.
const src = 'create:item_vault_54:g2', dst = 'create:item_vault_54:g1';
const before = syntheticB7(false);
const after = syntheticB7(true);
afterEach(cleanup);
it('target-only references do not trigger a warning', () => {
  expect(groupMergeWarning(before, src, dst)).toBeNull();
});
it('lists only the outgoing or incoming pipes that will actually be lost', () => {
  const warning = groupMergeWarning(after, src, dst)!;
  expect(warning.details).toHaveLength(1);
  expect(warning.details[0]).toContain('p12v-split');
  expect(warning.details[0]).toContain('已停用');
  expect(groupMergeWarning(after, dst, src)!.details).toHaveLength(2);
  expect(groupMergeWarning(after, 'create:item_vault_56:g1', dst)!.details).toHaveLength(2);
});
it('defaults to cancel; Esc and cancel never accept; stale authorization is disabled', () => {
  const onAccept=vi.fn(), onCancel=vi.fn();
  const props={...groupMergeWarning(after,src,dst)!,confirmLabel:'确认合并并删除管道',error:'',submitting:false,onAccept,onCancel};
  const view=render(<ConfirmDialog {...props} disabledReason={null}/>);
  const cancel=screen.getByRole('button',{name:'取消'});
  expect(document.activeElement).toBe(cancel);
  const accept=screen.getByRole('button',{name:props.confirmLabel});
  fireEvent.keyDown(cancel,{key:'Escape'}); fireEvent.click(cancel);
  expect(onCancel).toHaveBeenCalledTimes(2);
  view.rerender(<ConfirmDialog {...props} disabledReason="工厂数据已变化"/>);
  fireEvent.click(accept); expect(onAccept).not.toHaveBeenCalled();
  view.rerender(<ConfirmDialog {...props} disabledReason={null}/>);
  fireEvent.click(accept); expect(onAccept).toHaveBeenCalledTimes(1);
});
