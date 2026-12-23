import { Background } from './background.ts';
import type { Bot, BotTools } from './bots/bot.ts';
import { DiscordBot } from './bots/discord/bot.ts';
import { DiscordHttpClient } from './bots/discord/client.ts';
import { TelegramBot } from './bots/telegram/bot.ts';
import { TelegramHttpClient } from './bots/telegram/client.ts';
import { DiskStore } from './cache/disk-store.ts';
import { RenderCache } from './cache/render-cache.ts';
import type { Config } from './config.ts';
import { MemoryLimiters } from './limits/memory-limiters.ts';
import type { RateLimiters } from './limits/rate-limiter.ts';
import { RedisLimiters } from './limits/redis-limiters.ts';
import { sceneModelFrom } from './model.ts';
import type { Log } from './observe/log.ts';
import type { Meters } from './observe/meters.ts';
import { observedModel, observedPictures, observedRenderer, observedVideoMaker } from './observe/observed.ts';
import { OpenPictures } from './pictures/open-pictures.ts';
import { RenderPool } from './pool.ts';
import { Studio } from './studio.ts';
import { Ffmpeg } from './video/ffmpeg.ts';

/** Everything the server is made of. This file alone decides which implementation stands behind each interface. */
export interface Services {
  config: Config;
  studio: Studio;
  bots: Bot[];
  limiters: RateLimiters;
  background: Background;
  log: Log;
  meters: Meters;
}

export function createStudio(
  config: Config,
  log: Log,
  meters: Meters,
  options: { timeLimit?: number } = {},
): Studio {
  return new Studio({
    renderer: observedRenderer(new RenderPool({ ffmpeg: config.ffmpeg, ...options }), meters),
    cache: new RenderCache(new DiskStore(config.cacheDir, config.cacheBytes), log, meters),
    videoMaker: observedVideoMaker(new Ffmpeg(config.ffmpeg), meters),
    pictures: observedPictures(new OpenPictures(), meters),
    model: config.model && observedModel(sceneModelFrom(config.model), meters),
  });
}

export function createBots({ discord, telegram }: Config, tools: BotTools): Bot[] {
  const bots: Bot[] = [];
  if (discord) {
    const client = new DiscordHttpClient(discord.appId, discord.botToken);
    bots.push(
      new DiscordBot(tools, client, {
        publicKey: discord.publicKey,
        canRegister: discord.botToken !== '',
      }),
    );
  }
  if (telegram) bots.push(new TelegramBot(tools, new TelegramHttpClient(telegram.token), telegram.secret));
  return bots;
}

export function createServices(config: Config, log: Log, meters: Meters): Services {
  const studio = createStudio(config, log, meters);
  const background = new Background(log);
  return {
    config,
    studio,
    background,
    log,
    meters,
    bots: createBots(config, { studio, background, log, meters, origin: config.origin }),
    limiters: config.redisUrl ? new RedisLimiters(config.redisUrl, log) : new MemoryLimiters(),
  };
}
