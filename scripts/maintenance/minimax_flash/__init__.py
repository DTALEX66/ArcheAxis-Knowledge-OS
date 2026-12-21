"""Offline audit helpers for the MINIMAX-M3.1-FLASH review tree.

Everything in this package is local and read-only against the tree it is given:
no network, no model call, no write into the reviewed source tree. Results are
written only under the caller-provided output directory.
"""
