# Frameworks and bundlers

## The idea

A framework is JavaScript that midair already reads, plus three things: it holds your functions, it gives files a meaning, and it rebuilds your code. So midair does not learn frameworks. It asks the bundler what the framework's own compiler made of the files, updates those functions like any others, and only has to know how to make the framework draw again.

- **`src/bundlers/`**, one file each: `is(dir)`, `read(dir, c)`, `pack(dir, files, how)`. Optional: `keep` (imports stay as written), `assets` (new styles and pictures), `site`, `framework`. The shared part is `index.js`, with `release(c, version, how)` and `write(c, r)`. Then call `publish(cfg, r)` from `release.js`.
- **`src/frameworks/index.js`**, one line each: the package, and how its components behave.
  - `in: 'any'`: noting that a function was used costs nothing (Vue, Lit).
  - `in: 'component'`: only allowed inside components (hooks: React, Preact).
  - `once: true`: a component runs a single time (Svelte, Solid). A changed one starts afresh in its place and gets its state handed over.
- **`src/frameworks/page/<name>.js`**: how to draw again, 3 to 40 lines.

**To add a framework:** a line in the table, a page file, its starter app in the lab. A new bundler is one file in `src/bundlers/` and a line in its `index.js`.

## Details worth knowing

- Each compiled file brings its own part (`$r.gen`), so a page loads only what it needs. `$r.opens` says how to load the rest.
- Top-level names that the framework's compiler wrote are replaced without questions (`given.wrote`). Their effects have `auto: 'run'`.
- Classes with decorators can change their methods. Changed fields, constructors or decorators are refused with a reason.
- A React component whose hooks changed, also inside the project's own `use…` hooks, becomes a new component and loses its state, as in React's own hot reload.
- Next: `withMidair` from `midair/next` wraps the config. A loader gives the browser midair's version of the files in `.midair/files`, and updates are served from `public/_midair`. After an update the page takes the new build's id and calls `router.refresh()`, so server parts are new too.

## Results

- **Starter apps from `create-vite`, three releases each, in Chrome:** react, preact, vue, svelte, solid and lit all looked the same as a fresh start, reacted correctly to clicks, and kept typed text and focus.
- **After that, files were made to bring their own parts.** Only react and svelte were run again since. **Run vue, preact, solid and lit again.**
- **Next 16.5.3:** release 2 works: client code, server text, counter, typed text, focus, navigation, one page load.

## Broken: the third Next release

It adds files, hooks, a CSS module and a page. After the update the page's `h1` is gone, so `next.mjs` stops with `Cannot read properties of null (reading 'textContent')`. The cause is not known, because the error on the page was not read yet. Print `p.errs` and `document.body.innerText` before `look()`.

To look at first:
1. Elements that the server made still point to the old `Notes` and `Player`, whose hooks changed.
2. Loading the new styles through the old page's Turbopack loader (`assets()`, `midair.news.js`).
3. `$r.see` for components that are new.

Release one change at a time to see which one breaks it.

## Open

- `src/cli.js` does not know bundlers yet. No tests and no user documentation.
- Vite: changed CSS and new class names do not reach pages that are open.
- Next on Vercel: with skew protection, addresses carry `?dpl=`, and a new file would be asked from the old deployment. Also open is where the `releases` maps live when Vercel builds.
- Packages that are new in an update are packed separately, so they must not hold state that the page shares.
- Next with webpack has a rule in `next-config.js` that was never tried.

## Towards 100% automatic

- **Let the lab find how to draw again.** Try the known ways on a framework's own starter app and keep the one that looks the same as a fresh start. Then a new framework needs no page file.
- Read `in` and `once` from how the framework behaves in the lab instead of from the table.
- Keep the state of a component whose hooks changed, by matching hooks by name and order.
- SvelteKit, Nuxt, Astro, SolidStart and React Router build with Vite: try them as they are. Then webpack, Angular and Qwik.

## The trial scripts

In [frameworks/](frameworks/), copied unchanged. They expect the layout of `<workspace>/fw`: a copy of this package in `midair/`, starter apps from `npm create vite` in `lab/app-<name>-ts` with their packages in `lab/node_modules`, and `next1/` after `npm install`. **`<workspace>/fw/midair` is older than the repo now: copy the package there again first.**

    sh lab.sh react-ts vue-ts        # three at a time
    node next.mjs                    # -u prints the update
    node t2.mjs next1 <file>         # one file as midair writes it

Chrome's path is written into `page.mjs` and `lab.mjs`. `next.mjs` puts the app's files back at the end.
