import { EventEmitter } from 'node:events';

class MarketLensEvents extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(200);
  }

  emitRun(runId: string, payload: Record<string, unknown>) {
    this.emit(`run:${runId}`, payload);
  }

  onRun(runId: string, listener: (payload: Record<string, unknown>) => void) {
    this.on(`run:${runId}`, listener);
    return () => this.off(`run:${runId}`, listener);
  }

  emitAlert(payload: Record<string, unknown>) {
    this.emit('alert', payload);
  }

  onAlert(listener: (payload: Record<string, unknown>) => void) {
    this.on('alert', listener);
    return () => this.off('alert', listener);
  }
}

export const eventBus = new MarketLensEvents();
