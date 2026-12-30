//! What midair does inside a running interpreter. The factory found out where the doors have to be (rust/read, doors.rs); this is behind
//! them. When a file was edited, it lets the interpreter itself load it, compares the new code with the old, and puts the new functions
//! where the old ones were: everywhere at once, and only when none of the changed ones is in the middle of something.
//! Nothing in here knows any language: what it goes by are the facts that the factory wrote into the interpreter.
#![allow(suspicious_runtime_symbol_definitions)] // bytes are bytes
mod book;
mod carry;
mod heap;
mod live;
