import type { DiscordClient, DiscordReply } from './client.ts';
import type { DISCORD_COMMANDS } from './commands.ts';

export class FakeDiscordClient implements DiscordClient {
  readonly replies: { interactionToken: string; reply: DiscordReply }[] = [];
  commands: typeof DISCORD_COMMANDS = [];

  async reply(interactionToken: string, reply: DiscordReply): Promise<void> {
    this.replies.push({ interactionToken, reply });
  }

  async registerCommands(commands: typeof DISCORD_COMMANDS): Promise<void> {
    this.commands = commands;
  }
}
