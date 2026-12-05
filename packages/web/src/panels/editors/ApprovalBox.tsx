import { useEffect, useState } from 'react';
import {
  approvalStatus,
  diffGoverning,
  governingSnapshot,
  lineDiff,
  revokeApproval,
  type FieldChange,
  type LlmStep,
} from '@rowtrace/core';
import { useApp } from '../../app/store';
import { getSettings, setSettings } from '../../app/keys';
import { Field, Icon } from '../../lib/ui';

const show = (v: unknown) =>
  v === undefined ? '(unset)' : typeof v === 'string' ? v : JSON.stringify(v, null, 2);

export function ApprovalBox({ step }: { step: LlmStep }) {
  const { session, approve, updateDoc } = useApp();
  const [by, setBy] = useState(getSettings().approverName);
  const [note, setNote] = useState('');
  const [changes, setChanges] = useState<FieldChange[] | null>(null);
  const status = session ? approvalStatus(step, session.registry) : null;
  const approvedSig = step.approval?.signature;
  const stepJson = JSON.stringify(step);

  useEffect(() => {
    let cancelled = false;
    setChanges(null);
    if (!session || !approvedSig || status?.state === 'approved') return;
    void session.store.loadApprovalSnapshot(approvedSig).then((snap) => {
      if (!cancelled && snap)
        setChanges(diffGoverning(snap, governingSnapshot(step, session.registry)));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, approvedSig, status?.state, stepJson]);

  if (!status) return null;
  if (status.state === 'approved' && step.approval) {
    return (
      <div
        className="flex flex-col gap-1.5 rounded-[10px] border border-emerald-200 bg-[#F3F9F5] p-3"
        data-testid="approval-box"
      >
        <div className="flex items-center gap-2">
          <span
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ok text-white"
            aria-hidden="true"
          >
            <Icon name="check" className="h-[11px] w-[11px]" />
          </span>
          <span className="text-[13px]">
            <span className="font-semibold">Approved</span> by {step.approval.by} on{' '}
            {step.approval.at?.slice(0, 10)}
          </span>
        </div>
        {step.approval.note && (
          <div className="pl-7 text-[12px] italic text-muted">
            &ldquo;{step.approval.note}&rdquo;
          </div>
        )}
        <div className="break-all pl-7 font-mono text-[10px] text-muted">{status.signature}</div>
        <button
          className="btn btn-danger ml-7 mt-0.5 h-7 self-start px-2.5 text-[12px] text-ink"
          onClick={() => updateDoc((d) => revokeApproval(d, step.id))}
        >
          Revoke approval
        </button>
      </div>
    );
  }
  return (
    <div
      className="space-y-2 rounded-[10px] border border-violet-200 bg-violet-50/40 p-3"
      data-testid="approval-box"
    >
      <div className="panel-title">Approval</div>
      {
        <>
          <div className="text-[12px] text-slate-700">
            {status.state === 'changed'
              ? 'Changed since the last approval. Full runs and exports are refused until it is approved again.'
              : 'Draft: preview it on a sample, then approve. Full runs and exports refuse draft LLM steps.'}
          </div>
          {status.state === 'changed' && (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-slate-600">Changes since approval</div>
              {changes === null ? (
                <div className="text-[11px] text-slate-500">
                  The approved version is not stored in this project, so a field diff is not
                  available. Use git history for pipeline.yaml.
                </div>
              ) : (
                changes.map((c) => (
                  <div key={c.field} className="rounded border border-slate-200 bg-white">
                    <div className="border-b border-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                      {c.field}
                    </div>
                    <pre className="max-h-48 overflow-auto px-1.5 py-1 text-[11px] leading-tight">
                      {lineDiff(show(c.before), show(c.after)).map((l, n) => (
                        <div
                          key={n}
                          className={
                            l.op === '+'
                              ? 'bg-emerald-50 text-emerald-800'
                              : l.op === '-'
                                ? 'bg-red-50 text-red-800'
                                : 'text-slate-500'
                          }
                        >
                          {l.op} {l.text}
                        </div>
                      ))}
                    </pre>
                  </div>
                ))
              )}
            </div>
          )}
          <Field label="Your name">
            <input
              className="input"
              value={by}
              onChange={(e) => setBy(e.target.value)}
              data-testid="approve-by"
            />
          </Field>
          <Field label="Note (optional)">
            <input
              className="input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Checked 25 preview rows"
            />
          </Field>
          <button
            className="btn btn-primary w-full justify-center"
            disabled={!by.trim()}
            data-testid="approve"
            onClick={() => {
              setSettings({ approverName: by.trim() });
              void approve(step.id, by.trim(), note.trim());
              setNote('');
            }}
          >
            Approve
          </button>
          <p className="text-[11px] text-slate-500">
            The approval (name, time, note, signature) is written into pipeline.yaml. For a real
            review gate, commit pipeline.yaml and review the change in a pull request.
          </p>
        </>
      }
    </div>
  );
}
