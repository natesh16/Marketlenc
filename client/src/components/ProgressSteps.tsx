import type { RunProgress } from '../lib/types';
import { formatTime } from '../lib/format';

const STEPS = ['queued', 'evidence', 'agents', 'persist', 'completed'];

const LABELS: Record<string, string> = {
  queued: 'Queued',
  evidence: 'Market evidence',
  agents: 'Research agents',
  persist: 'Persist result',
  completed: 'Completed',
  failed: 'Failed',
};

export default function ProgressSteps({ progress = [], status }: { progress?: RunProgress[]; status: string }) {
  const latest = new Map<string, RunProgress>();
  for (const entry of progress) latest.set(entry.step, entry);
  const failed = latest.get('failed');
  const steps = STEPS.map((step) => {
    const observed = latest.get(step);
    const index = STEPS.indexOf(step);
    const completedIndex = Math.max(...STEPS.map((name) => (latest.get(name)?.status === 'done' ? STEPS.indexOf(name) : -1)));
    if (status === 'completed' && step === 'completed') return { step, state: 'done', message: 'Research completed', at: observed?.at };
    if (observed?.status === 'done') return { step, state: 'done', message: observed.message, at: observed.at };
    if (observed?.status === 'running') return { step, state: 'running', message: observed.message, at: observed.at };
    if (index <= completedIndex + 1 && status !== 'failed') return { step, state: 'next', message: null, at: null };
    return { step, state: 'pending', message: null, at: null };
  });

  return (
    <div className="progress">
      {steps.map((step) => (
        <div className={`progress-step ${step.state}`} key={step.step}>
          <span className="progress-dot" aria-hidden />
          <div>
            <strong>{LABELS[step.step] ?? step.step}</strong>
            {step.message && <small>{step.message}</small>}
            {step.at && <small>{formatTime(step.at)}</small>}
          </div>
        </div>
      ))}
      {failed && (
        <div className="progress-step failed">
          <span className="progress-dot" aria-hidden />
          <div>
            <strong>Failed</strong>
            <small>{failed.message}</small>
          </div>
        </div>
      )}
    </div>
  );
}
