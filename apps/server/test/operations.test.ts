/** What whoever runs the server relies on: its log, its telemetry, its checks, and how it stops. */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPreset } from '@tonestrata/core/presets';
import { encodeScene } from '@tonestrata/core/share';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { describeError } from '../src/observe/log.ts';
import { fakeServices, readableLog } from './support.ts';

const payload = encodeScene(findPreset('cat-on-the-bed')!.scene);

describe('requests in the log', () => {
  it('have an id, a pattern and a status, but never the scene', async () => {
    const { log, lines } = readableLog();
    const { services } = fakeServices({ log });
    const app = createApp(services, '.');
    const reply = await app.request(`/cover/${payload}.png`);
    await app.request('/nothing-here');
    const [cover, nothing] = lines.filter(({ msg }) => msg === 'request');
    expect(cover).toMatchObject({ method: 'GET', status: 200, requestId: reply.headers.get('x-request-id') });
    expect(cover!.route).toBe('/cover/:file');
    expect(nothing).toMatchObject({ status: 404 });
    expect(JSON.stringify(lines)).not.toContain(payload);
    expect(JSON.stringify(lines)).not.toContain('nothing-here');
  });

  it('can be found from what a visitor is told', async () => {
    const { log, lines } = readableLog();
    const { services, renderer } = fakeServices({ log });
    renderer.failure = new Error('secret detail');
    const reply = await createApp(services, '.').request(`/audio/${payload}.mp3`);
    const { error } = await reply.json();
    expect(reply.status).toBe(500);
    expect(error).not.toContain('secret detail');
    const line = lines.find(({ msg }) => msg === 'request failed')!;
    expect(error).toContain(line.requestId);
    expect(JSON.stringify(line.err)).toContain('secret detail');
  });
});

it('keeps an error to its name, words and place', () => {
  const cause = Object.assign(new Error('refused'), { code: 'ECONNREFUSED', address: '10.0.0.1' });
  const error = Object.assign(new Error('no answer', { cause }), { requestBody: 'rain for my grandmother' });
  const described = JSON.stringify(describeError(error));
  expect(described).toContain('ECONNREFUSED');
  expect(described).not.toContain('grandmother');
  expect(described).not.toContain('10.0.0.1');
});

it('says it is not ready, but healthy, while it stops', async () => {
  const stopping = new AbortController();
  const app = createApp(fakeServices().services, '.', stopping.signal);
  expect((await app.request('/ready')).status).toBe(200);
  stopping.abort();
  expect((await app.request('/ready')).status).toBe(503);
  expect((await app.request('/health')).status).toBe(200);
});

// Windows ends a process outright, so there is no way to ask it to stop.
describe.skipIf(process.platform === 'win32')('the running server', () => {
  it('finishes a render under way, sends its telemetry, and exits cleanly', async () => {
    const received: Record<string, string> = {};
    const collector = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        received[request.url!] = (received[request.url!] ?? '') + Buffer.concat(chunks).toString('latin1');
        response.end();
      });
    });
    await new Promise<void>((resolve) => collector.listen(0, '127.0.0.1', resolve));
    const folder = mkdtempSync(join(tmpdir(), 'tonestrata-run-'));
    const server = spawn(
      process.execPath,
      ['--import', 'tsx', fileURLToPath(new URL('../src/main.ts', import.meta.url))],
      {
        env: {
          PATH: process.env.PATH,
          HOST: '127.0.0.1',
          PORT: '0',
          CACHE_DIR: folder,
          OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${(collector.address() as AddressInfo).port}`,
        },
      },
    );
    let output = '';
    server.stdout.on('data', (chunk) => {
      output += chunk;
    });
    server.stderr.on('data', (chunk) => {
      output += chunk;
    });
    const linesOf = () =>
      output
        .split('\n')
        .filter((line) => line.startsWith('{'))
        .map((line) => JSON.parse(line));
    let address: string | undefined;
    while (!address) {
      address = linesOf().find(({ msg }) => msg === 'tonestrata is ready')?.address;
      if (server.exitCode !== null) throw new Error(output);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const exited = new Promise<number | null>((resolve) => server.once('exit', resolve));
    const rendering = fetch(`${address}/audio/${payload}.mp3`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    server.kill('SIGTERM');
    const reply = await rendering;
    expect(reply.status).toBe(200);
    expect((await reply.arrayBuffer()).byteLength).toBeGreaterThan(1_000_000);
    expect(await exited).toBe(0);
    expect(linesOf().map(({ msg }) => msg)).toEqual(
      expect.arrayContaining(['stopping', 'request', 'stopped']),
    );
    expect(linesOf().find(({ msg }) => msg === 'request').trace_id).toMatch(/^[0-9a-f]{32}$/);
    expect(received['/v1/traces']).toContain('render export');
    expect(received['/v1/metrics']).toContain('http.server.request.duration');
    expect(JSON.stringify(received)).not.toContain(payload);
    collector.close();
    rmSync(folder, { recursive: true, force: true });
  }, 60_000);
});
