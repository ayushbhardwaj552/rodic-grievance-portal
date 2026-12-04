import { env } from '../../config/env.js';
import { logger } from '../../common/logger.js';
import { runMaintenanceSweep } from './escalation.service.js';

export function startEscalationWorker() {
  let timer = null;
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runMaintenanceSweep({ useAdvisoryLock: true });
    } catch (err) {
      logger.error('escalation_worker_error', {
        message: err instanceof Error ? err.message : String(err)
      });
    } finally {
      running = false;
    }
  };

  // Immediate catch-up sweep on boot
  void tick();
  timer = setInterval(() => void tick(), env.ESCALATION_POLL_MS);

  return {
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }
  };
}
