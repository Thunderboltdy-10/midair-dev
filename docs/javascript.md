# JavaScript and Electron

What connects the [shared core](../core/README.md) to programs in JavaScript, and to installed Electron applications. It reads what the bundler wrote, so TypeScript, JSX and whatever else becomes JavaScript needs nothing of its own.

**Status: experimental.** It works in an installed editor on several systems ([results](plan/README.md#where-it-stands)). No real application uses it yet.

## How it works

1. **A map** (`js/build/`). The built files of all processes are read together. The map says which functions there are, where work can begin, what is kept in memory, and which beginnings change it in which way.
2. **The image**. Every function first looks whether there is a newer version of it. That is the only change to the code. Variables and objects stay where they are.
3. **A release** (`js/publish.js`) holds the whole new version for the next start, and for each earlier version a plan and the functions that are different. It is signed with [TUF](https://theupdateframework.io) keys that stay with the developer.
4. **On the computer of the user** (`js/electron/`, `js/updater.js`, `js/store.js`) the release is verified and judged by the core, which also checks the plan again with its own maps. Then the core decides when.

A release that cannot follow while the program runs is kept for the next time the user starts the application, and is never counted as a live update.

## When an update can go in live

If everything that is kept in memory would be the same had the new version been there from the beginning. So a release can change what functions work out, what they show, send and write, add functions and messages, and change both processes at once. It cannot, for now, change the meaning or the first value of something that is kept, add listeners, or change the HTML, the styles or the shape of a class. Those wait for the next start.

## React

A library such as React is not followed. It is treated like the page: as surroundings, of which a short list says what they do. The list for React ([js/libraries/react.js](../js/libraries/react.js)) names each function with one of five words, and the rest of the build knows only these words. `js/build/library.js` puts the library into files of its own, which stay the same in every version.

What is only shown may change: texts, looks, pieces that keep nothing, and what handlers do. What React keeps by itself may not: where a state begins, the order of hooks, which parts there are, in which order and with which keys. After an update everything is shown once more, so the new words are there at once, in the same elements.

For now, classes that extend something of the library are not supported, and neither are functions that the list does not name. A program with one of them gets no live updates at all.

The first attempt was to follow React like any other code. It took far too long for half a megabyte, and the answer was always no: React keeps what it has shown and compares with it later, so every other word was something else that is kept.

## What is taken as given

The map follows values through the whole program and errs by seeing too much. Where it cannot follow, it refuses. These things it takes as given, and if one is not so, an update could be wrong:

- **What is on the screen is not worked out again**, except with React. Text that the old version has written stays until the program writes it anew.
- **What outside code keeps** is only seen for the parts of the system that are listed in `KEPT` in `js/build/map.js`: classes, attributes, storage, styles, the tree of the page, and bytes. A native module with a memory of its own is not seen.
- **A name that is worked out does not hit something of the system that the program also fills by its plain name**, as `element[name]` with `name` being `"title"`.
- **React may show things again at any time.** It says so itself. An effect that counts how often something was shown would count one more.
- **Nobody changes what belongs to the language**, such as `Array.prototype`.
- **Saved files** are as with any update: the new version has to be able to read what the old one wrote.

## What was wrong before

`test/binding/ways.test.js` has more than 160 small programs. In each, a number that is kept changes its unit, and the code gets to that number in another way. None of these updates may go in. When the list was first made, 23 of them did: by way of generators, iterators of one's own, getters, prototypes, functions that the language calls by itself (`valueOf`, `toJSON`, `then`), tagged templates, `Reflect`, a second view of the same bytes, and values that come back through a promise, an exception or a message to oneself. The same programs with nothing but another text have to be accepted, so that the answer is not simply always no.

Two mistakes in the hosts were found by running installed applications on slow machines: a message that came before the window listened was lost, and a process that died before it was connected kept every later update from going in. Both have their own test now.

## Trying it

```sh
npm ci
node --test "test/binding/*.test.js"
```

The installed editor, on a machine with a desktop (Linux also needs `xvfb`, `xdotool` and `openbox`, and has to be run as root, because it installs a package and makes a user):

```sh
node test/desktop/installed.js <an empty folder> <the folder of an unpacked Electron>
```
