import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from './worker/index.js' with { type: 'cf-worker' };

export default defineConfig({
  accountId: 'b0b5499f918a606cc5bb1006fa4672d4',
  worker: {
    name: 'mission-anti-burnout',
    entrypoint,
    compatibilityDate: '2026-12-30',
    observability: {
      enabled: true,
      logs: { enabled: true, invocationLogs: true },
      traces: { enabled: true, headSamplingRate: 0.2 }
    },
    assets: {
      htmlHandling: 'drop-trailing-slash',
      runWorkerFirst: ['/api/*', '/ws', '/health', '/host', '/play']
    },
    env: {
      ASSETS: bindings.assets()
    },
    exports: {
      GameRoomDO: exports.durableObject({
        storage: 'sqlite'
      })
    }
  }
});
