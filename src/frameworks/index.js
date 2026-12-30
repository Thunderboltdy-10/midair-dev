// Frameworks. The bundler says what a framework made of the files (see ../bundlers), and midair
// updates the functions it holds like any others. So a framework is described by one thing only:
// how to have it draw again. That is one small file in page/, and one line here.
//   package   what a file imports when it belongs to this framework
//   in        which functions tell the framework that they were used: 'any', where asking costs
//             nothing, or 'component', where the framework only allows it there (hooks)
//   once      a component runs a single time: one that changed has to start afresh in its place
export const frameworks = {
  react: { package: 'react', in: 'component' },
  preact: { package: 'preact', in: 'component' },
  solid: { package: 'solid-js', also: ['@solidjs/web'], once: true },
  svelte: { package: 'svelte', once: true },
  lit: { package: 'lit', in: 'any' },
  vue: { package: 'vue', in: 'any' },
};
export const of = (packages) => Object.keys(frameworks).find((k) => [frameworks[k].package, ...(frameworks[k].also ?? [])].some((n) => packages.some((p) => p === n || p.startsWith(n + '/')))) ?? null;
