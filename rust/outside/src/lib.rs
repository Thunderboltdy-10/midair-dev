//! Stands between a program and its system, for any program at all: nothing in here knows a language. A program that is living through
//! again what it has already been through must not notice: its clock says what it said then, chance falls the way it fell then, waiting
//! takes no time, and the ports it asks for are its own. What a program that runs as usual asks for goes straight to the system.
#![allow(clippy::missing_safety_doc, clippy::missing_transmute_annotations, invalid_runtime_symbol_definitions, suspicious_runtime_symbol_definitions, non_upper_case_globals)]
#[cfg(unix)] include!("unix.rs");
#[cfg(windows)] include!("win.rs");
