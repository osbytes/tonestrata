#!/bin/sh
# Proves that a built image works: no source inside, it serves, renders sound and draws pictures,
# and it stops without dropping anybody.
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
# Telemetry is on, because its library is loaded only then. The script below collects it, and is gone by the time the
# server stops: a missing collector must not hold it up.
docker run -d --name "$name" --platform "$platform" --tmpfs /cache:uid=0,mode=755 \
  -e OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 -e OTEL_BSP_SCHEDULE_DELAY=500 "$image" >/dev/null
link=$(docker exec "$name" tonestrata compose "rain on a tent" | grep '#s=') || { echo "the command line does not work"; exit 1; }
docker exec -i -e SCENE="${link##*#s=}" "$name" node --input-type=module <<'JS' || { docker logs "$name"; exit 1; }
import { createServer } from 'node:http';
const base = 'http://127.0.0.1:8787';
let telemetry = '';
const collector = createServer((request, reply) => {
  request.on('data', (chunk) => { telemetry += chunk.toString('latin1'); });
  request.on('end', () => reply.end());
}).listen(4318);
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
if (!(await fetch(`${base}/ready`)).ok) throw new Error('The server is not ready.');
await look('/', 'text/html', 500);
await look('/embed/', 'text/html', 100);
await look(`/cover/${process.env.SCENE}.png`, 'image/png', 5000);
await look(`/audio/${process.env.SCENE}.mp3`, 'audio/mpeg', 50000);
await look(`/video/${process.env.SCENE}.mp4`, 'video/mp4', 50000);
for (let tries = 0; !telemetry.includes('render export'); tries++) {
  if (tries > 40) throw new Error('No traces arrived.');
  await new Promise((done) => setTimeout(done, 250));
}
if (telemetry.includes(process.env.SCENE)) throw new Error('The traces hold a scene.');
collector.close();
collector.closeAllConnections();
JS
[ "$(docker exec "$name" stat -c %U /proc/1)" = node ] || { echo "the server does not run as node"; exit 1; }
# The longest sound it makes is still being rendered when the server is told to stop. It must be finished first.
docker exec "$name" node -e 'fetch(process.argv[1]).then((reply) => reply.arrayBuffer())' \
  "http://127.0.0.1:8787/export/wav/${link##*#s=}?seconds=600" >/dev/null 2>&1 &
sleep 1
docker stop --time 30 "$name" >/dev/null
code=$(docker inspect -f '{{.State.ExitCode}}' "$name")
logs=$(docker logs "$name" 2>&1)
[ "$code" = 0 ] || { echo "$logs"; echo "the server stopped with code $code"; exit 1; }
echo "$logs" | sed -n '/"msg":"stopping"/,$p' | grep '"route":"/export/:format/:payload"' | grep -q '"status":200' \
  || { echo "$logs"; echo "a render was dropped, or was over before the server was told to stop"; exit 1; }
echo "$logs" | grep -q '"msg":"stopped"' || { echo "$logs"; echo "the server did not finish stopping"; exit 1; }
if echo "$logs" | grep -qv '^{'; then echo "$logs"; echo "the log holds lines that are not JSON"; exit 1; fi
echo "$image works on $platform"
