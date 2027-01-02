# JavaScript in pages and in Electron

Node, browser pages and Electron use [the same analysis](languages.md). The [JavaScript build](../languages/js/build.js) reads bundled JavaScript, including output from TypeScript and JSX. The core works on a shared description of the program. JavaScript still supplies facts about the page, assets and hooks, and checks that it can actually generate a patch.

**Status: experimental.** It works in an installed editor on several systems ([results](plan/README.md#where-it-stands)). No real application uses it yet.

## How it works

1. **A map.** [The translator](../languages/js/program.js) reads the files of all roles together. [The linker](../languages/link.js) adds library behavior. The [core](../core/README.md) traces which actions can change retained state. The build adds window fields, hook order and asset digests to the map.
2. **The image.** [The code generator](../js/build/image.js) arranges for replaceable functions to look up their current implementation. Existing variables and objects stay where they are. A plan that cannot be turned into a patch has to wait for the next launch.
3. **A release** (`js/publish.js`) holds the whole new version for the next start, and for each earlier version a plan and the functions that are different. It is signed with [TUF](https://theupdateframework.io) keys that stay with the developer.
4. **On the computer of the user** (`js/electron/`, `js/updater.js`, `js/store.js`) the release is verified and judged by the core, which also checks the plan again with its own maps. Then the core decides when.

A release that cannot follow while the program runs is kept for the next time the user starts the application, and is never counted as a live update.

## When an update can go in live

If everything that is kept in memory would be the same had the new version been there from the beginning. So a release can change what functions work out, what they show, send and write, add functions and messages, and change both processes at once. It cannot, for now, change the meaning or the first value of something that is kept, add listeners, or change the HTML, the styles or the shape of a class. Those wait for the next start.

## React

A library such as React is not followed. It is treated like the page: as surroundings, of which a short list says what they do. The list for React ([js/libraries/react.js](../js/libraries/react.js)) says in a few words what each name does, and the rest of the build knows only these words. `js/build/library.js` puts the library into files of its own, which stay the same in every version.

What is only shown may change: texts, looks, and pieces that keep nothing. What a handler does may change too, as long as nothing that is kept comes out differently. What React keeps by itself may not: where a state begins, the order of hooks, which parts there are, in which order and with which keys. After an update everything is shown once more, so the new words are there at once, in the same elements. React leaves out a part when nothing above it has changed. So every part hears of the version through a context of its own, which changes nothing about what React keeps.

The router has [a list too](../js/libraries/react-router.js). For now, classes that extend something of a library are not supported, and neither are functions that no list names. The same goes for any other library that is loaded from outside, or a name like `jQuery` that neither the program nor the system defines. A program with one of these gets no live updates at all.

What a `useMemo` works out counts as kept, although React could work it out again. So a list that is filtered in another way has to wait for the next start.

The first attempt was to follow React like any other code. It took far too long for half a megabyte, and the answer was always no: React keeps what it has shown and compares with it later, so every other word was something else that is kept.

## Pages in a browser

`js/web/pack.js` writes plain files for any web server. What runs, what decides and what looks for releases are all in the page. It checks the signatures and the plan itself, and runs no code that is not what was signed. `eval` is not used, so a strict `Content-Security-Policy` is fine, but it has to allow `'wasm-unsafe-eval'`. An open page looks for releases every few minutes, and when somebody comes back to it. HTML and styles do not change live yet, each tab is a program of its own, and nothing works without a network that did not before.

## What is taken as given

The map follows values through the whole program and errs by seeing too much. Where it cannot follow, it refuses. These things it takes as given, and if one is not so, an update could be wrong:

- **What is on the screen is not worked out again**, except with React. Text that the old version has written stays until the program writes it anew.
- **What outside code keeps** is only seen for the parts of the system that are listed in `asks` in `languages/js/library.json`: classes, attributes, storage, styles, the tree of the page, and bytes. A native module with a memory of its own is not seen.
- **A name of something in the page stands in the program.** With `element[name]` the program may reach any field of a page whose name it writes somewhere. It is taken as given that it does not put the name together from pieces or get it from elsewhere.
- **The document is not reached in a hidden way.** `document.title` is not the title of something in a list, unless the program could have the document under another name too, such as `element.ownerDocument`.
- **React may show things again at any time.** It says so itself. An effect that counts how often something was shown would count one more.
- **Nobody changes what belongs to the language**, such as `Array.prototype`.
- **Saved files** are as with any update: the new version has to be able to read what the old one wrote.

## What was wrong before

`test/binding/ways.test.js` has some 240 small programs. In each, a number that is kept changes its unit, and the code gets to that number in another way. None of these updates may go in. When the list was first made, 23 of them did: by way of generators, iterators of one's own, getters, prototypes, functions that the language calls by itself (`valueOf`, `toJSON`, `then`), tagged templates, `Reflect`, a second view of the same bytes, and values that come back through a promise, an exception or a message to oneself. Another 13 were found later, when a real change of a real game was accepted although it should not have been: a function that had been given away was called by way of `.call`, as what goes through a list, or as what a timer waits for. The same programs with nothing but another text have to be accepted, so that the answer is not simply always no. All of them go through the shared analysis too. It lets none of them in that must not, and is too careful with sixteen, which the test names.

Two mistakes in the hosts were found by running installed applications on slow machines: a message that came before the window listened was lost, and a process that died before it was connected kept every later update from going in. Both have their own test now.

## Trying it

```sh
npm ci
node --test "test/binding/*.test.js"
```

A page, with Playwright (`BROWSERS=chromium,firefox,webkit`, and `TODO` is the folder of TodoMVC's React example with its libraries):

```sh
node --test test/web/page.test.js
```

The installed editor, on a machine with a desktop (Linux also needs `xvfb`, `xdotool` and `openbox`, and has to be run as root, because it installs a package and makes a user):

```sh
node test/desktop/installed.js <an empty folder> <the folder of an unpacked Electron>
```
