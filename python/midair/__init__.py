"""midair for Python: update a running program without stopping it.

    import midair
    midair.watch("releases")        # look for updates in the background
    midair.apply(update)            # or apply one yourself

Functions are replaced by giving the live function object a new code object, so every
reference to it stays valid and an unchanged program pays nothing at all.
"""
from .runtime import apply, rollback, watch, live, version, verifier, check, UpdateFailed  # noqa: F401
