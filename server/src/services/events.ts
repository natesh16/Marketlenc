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

  emitAlertMonitor(payload: Record<string, unknown>) {
    this.emit('alert_monitor', payload);
  }

  onAlertMonitor(listener: (payload: Record<string, unknown>) => void) {
    this.on('alert_monitor', listener);
    return () => this.off('alert_monitor', listener);
  }

  emitAlgo(payload: Record<string, unknown>) {
    this.emit('algo', payload);
  }

  onAlgo(listener: (payload: Record<string, unknown>) => void) {
    this.on('algo', listener);
    return () => this.off('algo', listener);
  }
}

export const eventBus = new MarketLensEvents();
