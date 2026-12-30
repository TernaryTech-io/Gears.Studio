# Gears.Studio

The web UI of [Gears](https://github.com/TernaryTech-io/Gears), a self-hosted low-code builder for
data-driven applications.

It's where people design models, pages, queries and pipelines, manage environments and users, and open
the apps they build. It's a single-page app in Vue 3, TypeScript and Vite, with components from
[Gears UI](https://github.com/TernaryTech-io/Gears.UI). Everything it shows comes from
[Gears.Server](https://github.com/TernaryTech-io/Gears.Server)'s API.

> To run Gears, start from the [Gears](https://github.com/TernaryTech-io/Gears) repository: its Docker
> Compose files run the Studio, the server and a database together. This one is for working on the
> Studio.

## Run it

Needs Node 22 (20.19 at least), and a Gears server on http://localhost:5180: `dotnet run` in Gears.Server.

```
npm install
npm run dev       # http://localhost:5173, with hot reload
```

The dev server passes the API's and the apps' addresses on to the Gears server (`vite.config.ts`).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | The dev server. |
| `npm run build` | Checks the types, then builds the site into `../Server/wwwroot`. |
| `npm run typecheck` | Checks the types, and that nothing from Gears UI 0.x is left. |
| `npm run check:sizes` | Lists fixed spacing in the components an app draws. |
| `npm run test:expressions` | Runs the `{{ }}` expressions' cases. |
| `npm run test:density` | Runs every browser test in `e2e/`. |

**`npm run build` empties `../Server/wwwroot` first.** That's right in the Gears repository, where the server
is beside the Studio in `src/`. Anywhere else, build into a folder of this repository:

```
npm run build -- --outDir dist
```

If the build runs out of memory, set `NODE_OPTIONS=--max-old-space-size=4096`.

## What's inside

| Path | What |
|---|---|
| `src/router.ts`, `src/views/` | The addresses, and the page for each. |
| `src/api.ts` | The calls to the server. |
| `src/components/` | The project's sections and their dialogs. |
| `src/components/pages/` | The Page Builder, and the components a page is made of. |
| `src/components/runtime/` | The app runtime: a project's pages as its users see them. |
| `src/components/pipelines/` | The pipeline and workflow canvas. |
| `src/components/ai/` | The AI features. |
| `src/kitchen-sink/` | Every page component with fixed data, for the browser tests. |
| `src/assets/main.css` | The Studio's styles, on top of Gears UI's. |
| `public/` | Icons, and what makes the Studio an installable app: its manifest and service worker. |
| `e2e/` | The browser tests (Playwright). |
| `docker/`, `Dockerfile` | The image. |

## Styling

- **Gears UI 1.0** is shadcn-vue on Tailwind CSS v4, with Tabler Icons. Bootstrap and Tabler classes, `T*`
  tags and `--t-*` variables are from 0.x and do nothing now. The build fails when it finds one.
- **Density:** what an app draws takes its spacing from the density, which sets `--spacing`. Use
  Tailwind's spacing classes (`p-3`, `gap-2`) or `calc(var(--spacing) * n)`, never a fixed size. A line
  that must keep one says why in a comment with `size-ok`.
- **A Gears UI change** reaches the Studio once it's published and its version is raised in
  `package.json`.

## Browser tests

```
npx playwright install chromium          # once
npm run test:density
npm run test:density -- density.spec.ts  # one file
```

They start a dev server of their own on port 5174, with fake data, so they need no Gears server.

- **`density.spec.ts`** opens the kitchen sink (`/kitchen-sink` under `npm run dev`) at each density, width
  and mode. Sizes must follow the density, and nothing may scroll the page sideways.
- **`canvas.spec.ts`** checks that the Page Builder draws pages as the app does.
- **The others** cover a section or a feature each.

Some compare screenshots with `e2e/__screenshots__`. After an intended change, take them again with
`-- --update-snapshots`. Fonts draw differently on each system, so each has pictures of its own, and
only Linux's are in the repository.

**Files shared with Gears.Core:** `scripts/ExpressionCases.json` is a copy of Gears.Core's, whose tests check
it, as they do the kitchen sink's component catalog. After a change there, run its tests with
`GEARS_UPDATE_FIXTURES=1` to write the copies again.

## The Docker image

```
docker build -t gears-studio .
```

It's the built site on nginx, listening on port 8080, which sends the API's addresses on to the server, so
a browser sees one address for both.

| Setting | Default | What |
|---|---|---|
| `GEARS_SERVER` | `server:8080` | The server's host and port. |
| `GEARS_TRUSTED_PROXY` | `127.0.0.1` | A reverse proxy in front of this, whose forwarded headers are believed: its address or network. |

**A new address on the server** needs a line in `docker/nginx.conf.template`, and in the proxy in
`vite.config.ts` if it's used in development. Otherwise the Studio answers it with its own page.

## Releases

Every merge to main is a release. Gitea builds it and tags the commit with the next patch version
(`eng/release.sh`). The tag is mirrored to GitHub, whose workflow publishes
`ghcr.io/ternarytech-io/gears.studio` at that version and as `latest`.

For a new minor or major, raise `version` in `package.json`: `0.5.0` there makes the next release `0.5.1`.
When a change needs the server too, merge the server's first, so the Studio never calls an API that isn't
there yet.
