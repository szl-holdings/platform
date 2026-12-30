import { createServer } from 'node:http';
import {
  billingConfigFromEnv,
  createBillingReadHandler,
  type BillingReadConfig,
} from './billing-read-server.ts';

/** Dedicated read transport. No checkout, portal, webhook or catch-all billing mount. */
export function billingReadServer(config: BillingReadConfig) {
  const handle = createBillingReadHandler(config);
  const server = createServer(
    { headersTimeout: 5000, requestTimeout: 9000, keepAliveTimeout: 5000 },
    (req, res) => {
      const unavailable = () => {
        if (res.destroyed || res.writableEnded) return;
        if (res.headersSent) {
          res.destroy();
          return;
        }
        res.writeHead(503, {
          'cache-control': 'private, no-store',
          'content-type': 'application/json',
          connection: 'close',
        });
        res.end('{"error":"readback_unavailable"}');
      };
      // Bound the complete exchange even when a dependency ignores cancellation.
      const deadline = setTimeout(unavailable, 8500);
      deadline.unref();
      res.once('close', () => clearTimeout(deadline));
      if (
        req.headersDistinct.host?.length !== 1 ||
        [
          'origin',
          'authorization',
          'cookie',
          'x-csrf-token',
          'x-szl-expected-account',
          'x-szl-billing-read',
        ].some((name) => (req.headersDistinct[name]?.length ?? 0) > 1)
      ) {
        res.writeHead(400, { 'cache-control': 'no-store', connection: 'close' });
        res.end();
        return;
      }
      void handle(req, res).catch(unavailable);
    },
  );
  server.maxHeadersCount = 80;
  return server;
}

export function readPort(value: string | undefined): number {
  if (!value || !/^[1-9]\d{3,4}$/.test(value) || Number(value) < 1024 || Number(value) > 65535) {
    throw new Error('SZL_BILLING_READ_PORT must be an unprivileged TCP port');
  }
  return Number(value);
}

if (import.meta.main) {
  const port = readPort(process.env.SZL_BILLING_READ_PORT);
  const server = billingReadServer(billingConfigFromEnv(process.env));
  server.on('error', () => {
    process.stderr.write('Could not start the billing read listener\n');
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1');
  const stop = () => server.close();
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
