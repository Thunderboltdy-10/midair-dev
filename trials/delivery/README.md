# A draft: an app with midair inside that fetches its own updates

`app.rs` was written for `rust/run` and has never been compiled or run. It sketches `midair init` (makes a signing key), `midair release` (a signed list of every file, only the changed ones to fetch, and a folder to give to new users whose program is midair itself under the app's name), and what an installed app does: look for a newer version, check the signature and every file, put it beside the running one, and finish a switch that was interrupted. It knows nothing about how a new version takes over.
