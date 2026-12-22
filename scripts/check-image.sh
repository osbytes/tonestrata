#!/bin/sh
# Proves that a built image works: no source inside, and it serves, renders sound and draws pictures.
# Usage: scripts/check-image.sh <image> [platform]
set -eu
image="${1:?usage: check-image.sh <image> [platform]}"
platform="${2:-linux/amd64}"

found=$(docker run --rm --platform "$platform" --entrypoint sh "$image" -c \
  'find /app -path "*/node_modules" -prune -o \( -name "*.ts" -o -name "*.tsx" -o -name "*.map" \) -print')
[ -z "$found" ] || { echo "source found in $image:"; echo "$found"; exit 1; }

name="check-image-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
# A volume owned by root, as many hosts mount it.
docker run -d --name "$name" --platform "$platform" --tmpfs /cache:uid=0,mode=755 "$image" >/dev/null
link=$(docker exec "$name" tonestrata compose "rain on a tent" | grep '#s=') || { echo "the command line does not work"; exit 1; }
docker exec -i -e SCENE="${link##*#s=}" "$name" node --input-type=module <<'JS' || { docker logs "$name"; exit 1; }
const base = 'http://127.0.0.1:8787';
for (let tries = 0; ; tries++) {
  const up = await fetch(`${base}/health`).then((reply) => reply.ok, () => false);
  if (up) break;
  if (tries > 120) throw new Error('The server did not start.');
  await new Promise((done) => setTimeout(done, 500));
}
const look = async (path, type, atLeast) => {
  const reply = await fetch(base + path);
  const bytes = (await reply.arrayBuffer()).byteLength;
  const found = reply.headers.get('content-type') ?? '';
  console.log(reply.status, path, found, bytes);
  if (!reply.ok || !found.startsWith(type) || bytes < atLeast) throw new Error(`${path} is wrong.`);
};
console.log(await (await fetch(`${base}/health`)).text());
await look('/', 'text/html', 500);
await look('/embed/', 'text/html', 100);
await look(`/cover/${process.env.SCENE}.png`, 'image/png', 5000);
await look(`/audio/${process.env.SCENE}.mp3`, 'audio/mpeg', 50000);
await look(`/video/${process.env.SCENE}.mp4`, 'video/mp4', 50000);
JS
[ "$(docker exec "$name" stat -c %U /proc/1)" = node ] || { echo "the server does not run as node"; exit 1; }
echo "$image works on $platform"
