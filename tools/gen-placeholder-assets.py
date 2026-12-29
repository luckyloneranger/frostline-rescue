"""Regenerate Frostline Rescue art (P1 art pass).

The P0 geometric PNG placeholders were replaced by original SVG art authored as code in
tools/art/gen-art.mjs. This wrapper keeps the documented command working:

    python3 tools/gen-placeholder-assets.py          # write public/assets/art, icons, manifest, provenance
    python3 tools/gen-placeholder-assets.py --check  # fail if any generated file is stale
"""
import os, subprocess, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
sys.exit(subprocess.call(['node', os.path.join(ROOT, 'tools', 'art', 'gen-art.mjs'), *sys.argv[1:]]))
