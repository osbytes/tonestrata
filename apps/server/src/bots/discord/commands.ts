export const DISCORD_COMMANDS = [
  {
    name: 'tonestrata',
    description: 'Play soundscapes and backing tracks',
    // Works in servers, direct messages and group chats, installed to a server or to one person.
    integration_types: [0, 1],
    contexts: [0, 1, 2],
    options: [
      {
        type: 1,
        name: 'compose',
        description: 'Make a sound from a description',
        options: [
          {
            type: 3,
            name: 'description',
            description: 'Rain on a tent with soft piano',
            required: true,
            max_length: 300,
          },
        ],
      },
      {
        type: 1,
        name: 'scene',
        description: 'Play a ready-made scene',
        options: [
          {
            type: 3,
            name: 'name',
            description: 'Start typing to search',
            required: true,
            autocomplete: true,
          },
        ],
      },
      { type: 1, name: 'open', description: 'Open the studio inside Discord' },
    ],
  },
];
