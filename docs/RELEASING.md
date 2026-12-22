# Releasing

The app ships as one image with one version, the one in `apps/server/package.json`. The other packages are built into
it and have no version of their own.

## With each change

Run `pnpm changeset`, pick `@tonestrata/server`, and say what changed the way someone using the app would. For work nobody
notices, `pnpm changeset --empty`. CI asks for one on every pull request.

Before 1.0: **patch** for fixes and small improvements, **minor** for anything new or breaking. If whoever runs a server
has to do something, start a line with `**Upgrade:**`.

## Making a release

1. `version.yml` keeps a pull request called "Release" open, with the next version and its changelog. Merge it.
2. That tags `vX.Y.Z`. `release.yml` builds the image for amd64 and arm64, checks that it serves, renders and draws on
   both, and only then publishes `X.Y.Z`, `X.Y` and `latest` to ghcr.io, with a list of its parts (SBOM).
3. The GitHub release gets the notes from the changelog, and a compose file that asks for exactly that version.

For a trial version, `pnpm changeset pre enter beta`, and `pnpm changeset pre exit` afterwards. It never becomes `latest`.

To check an image yourself: `docker build -t app:rc . && sh scripts/check-image.sh app:rc`.

## Once per repository

- **`RELEASE_TOKEN`** (Settings, Secrets and variables, Actions): a fine-grained token for this repository with
  contents and pull requests set to read and write. A tag pushed with GitHub's own token would not start `release.yml`.
  Without it, `version.yml` only prints a warning.
- The image starts out private. To let anyone pull it, change its visibility on its package page.
- While the repository is private, the signed proof of where the image came from is left out, because GitHub offers it
  only for public repositories or on its Enterprise plan.
