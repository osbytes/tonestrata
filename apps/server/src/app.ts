import { existsSync, readFileSync } from 'node:fs';
import { serveStatic } from '@hono/node-server/serve-static';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { ModelError } from '@tonestrata/core/models';
import { findPreset } from '@tonestrata/core/presets';
import { Scene } from '@tonestrata/core/scene';
import { decodeScene, ShareError } from '@tonestrata/core/share';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import * as z from 'zod';
import about from '../package.json' with { type: 'json' };
import { BusyError, RequestError } from './errors.ts';
import { limitTo } from './limits/middleware.ts';
import { createMcpServer } from './mcp.ts';
import { observeRequests } from './observe/requests.ts';
import { homeTags, oembed, previewTags } from './page.ts';
import type { Services } from './services.ts';
import { EXPORTS, LONGEST_EXPORT, RENDER_VERSION, readScene } from './studio.ts';

const ComposeRequest = z.object({
  text: z.string().trim().min(1).max(600),
  current: Scene.optional(),
  earlier: z.array(z.string().max(600)).max(12).default([]),
  model: z.boolean().default(false),
});
const Seconds = z.coerce.number().int().min(1).max(LONGEST_EXPORT).optional();
const FOREVER = 'public, max-age=31536000, immutable';
/** An engine update changes how the same address sounds, so rendered files are asked about again. */
const A_DAY = 'public, max-age=86400';

/** `webRoot` is the folder with the built studio. `stopping` tells when no new visitors should be sent here. */
export function createApp(
  { config, studio, bots, limiters, background, log, meters }: Services,
  webRoot: string,
  stopping?: AbortSignal,
): Hono {
  const app = new Hono();
  const originOf = (context: Context) => config.origin || new URL(context.req.url).origin;
  const limit = (name: string, requests: number) =>
    limitTo(name, requests, { limiters, meters, trustProxy: config.trustProxy });
  const media = limit('media', 60);
  const heavy = limit('heavy', 12);
  const calls = limit('calls', 60);

  app.onError((error, context) => {
    if (
      error instanceof ShareError ||
      error instanceof RequestError ||
      error instanceof z.ZodError ||
      error instanceof SyntaxError
    ) {
      return context.json(
        { error: error instanceof z.ZodError ? z.prettifyError(error) : error.message },
        400,
      );
    }
    if (error instanceof BusyError) {
      context.header('Retry-After', '30');
      return context.json({ error: error.message }, 503);
    }
    if (error instanceof ModelError) return context.json({ error: error.message }, 502);
    const id = context.get('requestId');
    log.error({ err: error, requestId: id }, 'request failed');
    return context.json(
      { error: `Something went wrong on the server. If you report it, mention ${id}.` },
      500,
    );
  });

  app.use(observeRequests(log, meters));

  app.use(
    secureHeaders({
      // Embeds, Discord and Telegram all show these pages in frames and load the player from other sites.
      xFrameOptions: false,
      crossOriginResourcePolicy: 'cross-origin',
      crossOriginOpenerPolicy: false,
      strictTransportSecurity: false,
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'blob:', 'https://telegram.org'],
        workerSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        // A scene's picture can be on any site. It loads when someone turns to it.
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'blob:', 'https:'],
        // People can point the studio at their own model, at any address.
        connectSrc: ["'self'", 'https:', 'http:', 'ws:', 'wss:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    }),
  );
  for (const path of ['/embed/*', '/audio/*', '/video/*', '/cover/*', '/export/*', '/oembed'])
    app.use(path, cors());

  // The studio's script is large, and text shrinks to a third. Sound and pictures are compressed already.
  for (const path of ['/', '/s/*', '/p/*', '/assets/*', '/embed/*']) app.use(path, compress());

  // Whether to restart this server, and whether to send it visitors.
  app.get('/health', (context) => context.json({ ok: true, version: about.version }));
  app.get('/ready', (context) =>
    stopping?.aborted ? context.json({ ok: false, reason: 'stopping' }, 503) : context.json({ ok: true }),
  );

  app.get('/api/config', (context) =>
    context.json({
      origin: originOf(context),
      model: studio.model?.name ?? null,
      discordClientId: config.discord?.appId ?? null,
    }),
  );

  app.post('/api/compose', heavy, bodyLimit({ maxSize: 128 * 1024 }), async (context) => {
    const { text, current, earlier, model } = ComposeRequest.parse(await context.req.json());
    return context.json(
      await studio.compose(text, { current, earlier, model, signal: context.req.raw.signal }),
    );
  });

  const warm = async (scene: Scene, video: boolean) => {
    await Promise.all([studio.cover(scene), video && studio.video(scene)]).catch((error) => {
      // The chat app asks again by itself, and by then there may be room.
      if (!(error instanceof BusyError)) throw error;
    });
  };

  // Pages. The scene is in the address, so its card can be written into the page before any script runs.
  const page = async (context: Context, scene: Scene | undefined) => {
    const html = readPage(webRoot);
    if (!html)
      return context.text('The studio is not built yet. Run pnpm build, or open the dev server.', 503);
    if (!scene) return context.html(html.replace('<!--meta-->', () => homeTags(originOf(context))));
    const video = await studio.canMakeVideo();
    // Chat apps ask for the picture and video a moment after the page: start on them now.
    if (scene.layers.length > 0) background.start('preview', () => warm(scene, video));
    const tags = previewTags(scene, originOf(context), { path: new URL(context.req.url).pathname, video });
    return context.html(html.replace('<!--meta-->', () => tags));
  };
  app.get('/', (context) => page(context, undefined));
  app.get('/p/:id', media, (context) => {
    const preset = findPreset(context.req.param('id'));
    // Still the studio, which says that there is no such scene, but crawlers should not list it.
    if (!preset) context.status(404);
    return page(context, preset?.scene);
  });
  app.get('/s/:payload', media, (context) => {
    let scene: Scene | undefined;
    try {
      scene = decodeScene(context.req.param('payload'));
    } catch {
      // The studio says what is wrong with the link.
    }
    return page(context, scene);
  });

  app.get('/audio/:file{[\\w-]+\\.mp3}', media, async (context) =>
    sendFile(
      context,
      await studio.mp3(sceneFor(context.req.param('file')), undefined, context.req.query('loop') === '1'),
      'audio/mpeg',
    ),
  );
  app.get('/video/:file{[\\w-]+\\.mp4}', media, async (context) =>
    sendFile(context, await studio.video(sceneFor(context.req.param('file'))), 'video/mp4'),
  );
  app.get('/cover/:file{[\\w-]+\\.png}', media, async (context) =>
    sendFile(context, await studio.cover(sceneFor(context.req.param('file'))), 'image/png'),
  );
  app.get('/export/:format/:payload', heavy, async (context) => {
    const format = z.enum(EXPORTS).parse(context.req.param('format'));
    const file = await studio.export(sceneFor(context.req.param('payload')), format, {
      seconds: Seconds.parse(context.req.query('seconds')),
      loop: context.req.query('loop') !== 'false',
      origin: originOf(context),
    });
    context.header(
      'Content-Disposition',
      `attachment; filename="${file.name.replace(/[^\w .-]/g, '')}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    );
    return sendFile(context, file.bytes, file.mime);
  });

  app.get('/oembed', calls, (context) => {
    const { url = '', format = 'json', maxwidth, maxheight } = context.req.query();
    if (format !== 'json') return context.json({ error: 'Only JSON is available.' }, 501);
    let scene: Scene;
    try {
      if (new URL(url).host !== new URL(originOf(context)).host) throw new ShareError('Not from here');
      scene = readScene(url);
    } catch {
      return context.json({ error: 'This address is not a Tonestrata scene on this server.' }, 404);
    }
    const size = z.coerce.number().int().positive().optional();
    return context.json(
      oembed(scene, originOf(context), {
        width: size.parse(maxwidth),
        height: size.parse(maxheight),
      }),
    );
  });

  app.all('/mcp', calls, bodyLimit({ maxSize: 256 * 1024 }), async (context) => {
    // Nothing is ever sent unasked, so there is no stream to open or session to end.
    if (context.req.method !== 'POST') {
      context.header('Allow', 'POST');
      return context.json({ error: 'Send MCP messages with POST.' }, 405);
    }
    // Asked for by the MCP standard: a page on another site must not be able to use a server on this computer.
    const from = context.req.header('origin');
    if (from && from !== originOf(context)) return context.json({ error: 'Wrong origin.' }, 403);
    // One request, one message: a batch would get past the limit on calls.
    if (Array.isArray(await context.req.raw.clone().json()))
      return context.json({ error: 'Send one message at a time.' }, 400);
    // Stateless: each request gets its own server, so nothing is shared between clients.
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await createMcpServer(studio, originOf(context), { local: false }).connect(transport);
    return transport.handleRequest(context.req.raw);
  });

  for (const bot of bots) bot.routes(app);

  app.use('/assets/*', async (context, next) => {
    await next();
    if (context.res.ok) context.header('Cache-Control', FOREVER);
  });
  app.get('/embed', (context) => context.redirect(`/embed/${new URL(context.req.url).search}`));
  app.use('*', serveStatic({ root: webRoot }));
  app.notFound((context) => context.json({ error: 'There is nothing at this address.' }, 404));
  return app;
}

function sceneFor(file: string): Scene {
  return decodeScene(file.replace(/\.\w+$/, ''));
}

function readPage(webRoot: string): string | undefined {
  const path = `${webRoot}/index.html`;
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
}

/** Sends bytes, or the part asked for: Safari and chat apps will not play media without ranges. */
function sendFile(context: Context, bytes: Uint8Array, type: string): Response {
  const etag = `"${RENDER_VERSION}-${bytes.length}"`;
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': A_DAY, ETag: etag };
  if (context.req.header('if-none-match') === etag) return context.body(null, 304, headers);
  const range = /^bytes=(\d*)-(\d*)$/.exec(context.req.header('range') ?? '');
  // A range that ends before it starts is no range at all, says HTTP, so the whole file is sent.
  const backwards = range?.[1] && range[2] && Number(range[2]) < Number(range[1]);
  if (!range || backwards || (!range[1] && !range[2]))
    return context.body(Uint8Array.from(bytes), 200, { ...headers, 'Content-Length': String(bytes.length) });
  const start = range[1] ? Number(range[1]) : Math.max(0, bytes.length - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
  if (start > end) return context.body(null, 416, { 'Content-Range': `bytes */${bytes.length}` });
  const part = Uint8Array.from(bytes.subarray(start, end + 1));
  return context.body(part, 206, {
    ...headers,
    'Content-Range': `bytes ${start}-${end}/${bytes.length}`,
    'Content-Length': String(part.length),
  });
}
