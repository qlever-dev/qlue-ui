import re
from pathlib import Path
from typing import Any

import yaml

# Example queries live in per-endpoint directories as `.rq` files. Files created
# through the API use OS-safe, enumerated names (`example-001.rq`) so that the
# human-readable name — which may contain characters that are invalid in
# filenames on non-Linux systems (e.g. `"`, `?`, `:`) — can be stored in a
# leading "frontmatter" comment instead:
#
#     #+ title: My example query
#
#     SELECT * WHERE { ?s ?p ?o }
#
# The frontmatter is a YAML document: stripping the `#+ ` prefix from each
# leading line yields valid YAML, and the `title` key holds the name. Storing
# it as YAML means names with special characters are quoted correctly. Users
# may still drop in their own `.rq` files with arbitrary names; those without a
# `title` fall back to the filename as their name.
#
# An optional `order` key controls the position of an example in the listing,
# and an optional `section` key groups examples under a common header:
#
#     #+ title: My example query
#     #+ section: Spatial joins
#     #+ order: 20
#
# Examples are sorted by section first (see `_section_rank`), then by `order`
# ascending; those without an `order` sort after all ordered examples of their
# section. Ties, and unordered examples, fall back to filename order.
#
# Only the keys `title`, `section`, and `order` belong to the store. Any other
# key of the frontmatter (for example `result-plot`, which configures how the
# result is rendered) is part of the query: it is served and saved together
# with the query text.
_PREFIX = "#+"
_ENUMERATED_RE = re.compile(r"^example-(\d+)$")
_TOP_LEVEL_KEY_RE = re.compile(r"^([A-Za-z_][\w-]*)\s*:")
_TITLE_KEY = "title"
_ORDER_KEY = "order"
_SECTION_KEY = "section"
_STORE_KEYS = (_TITLE_KEY, _SECTION_KEY, _ORDER_KEY)


class _Unset:
    """Sentinel distinguishing an omitted argument from an explicit None."""


UNSET = _Unset()


def _strip_prefix(line: str) -> str | None:
    """The YAML content of a `#+` frontmatter line, or None if *line* is not
    one."""
    stripped = line.rstrip("\r\n")
    if not stripped.startswith(_PREFIX):
        return None
    content = stripped[len(_PREFIX) :]
    # Drop the single separating space.
    return content[1:] if content.startswith(" ") else content


def _split_frontmatter(text: str) -> tuple[dict[str, Any], str, str]:
    """Split *text* into (metadata, frontmatter_raw, query).

    The leading run of `#+ ...` lines is a YAML mapping. Its keys from
    `_STORE_KEYS` are the *metadata*, and *frontmatter_raw* are their lines
    verbatim, so that they can be preserved on update. All other lines of the
    block are part of the *query*, which is the text with the metadata lines
    removed (and, if nothing of the block remains, without the blank line
    after it).
    """
    lines = text.splitlines(keepends=True)
    end = 0
    while end < len(lines) and _strip_prefix(lines[end]) is not None:
        end += 1
    try:
        loaded = yaml.safe_load(
            "\n".join(_strip_prefix(line) or "" for line in lines[:end])
        )
    except yaml.YAMLError:
        loaded = None
    # A block that is not a YAML mapping is not ours, leave it in the query.
    if not isinstance(loaded, dict):
        return {}, "", text

    # Each top-level key owns its line and the (indented) lines after it.
    store_lines: list[str] = []
    query_lines: list[str] = []
    target = query_lines
    for line in lines[:end]:
        key = _TOP_LEVEL_KEY_RE.match(_strip_prefix(line) or "")
        if key:
            target = store_lines if key.group(1) in _STORE_KEYS else query_lines
        target.append(line)
    meta = {key: loaded[key] for key in _STORE_KEYS if key in loaded}

    # Absorb a single blank separator line into the frontmatter block.
    if not query_lines and end < len(lines) and lines[end].strip() == "":
        end += 1
    return meta, "".join(store_lines), "".join(query_lines + lines[end:])


def _join(frontmatter: str, query: str) -> str:
    """The file content for *frontmatter* (complete `#+` lines, see
    `_split_frontmatter` and `_dump_frontmatter`) and *query*. Metadata keys in
    the frontmatter of *query* itself are dropped, they are set via the API."""
    _, _, query = _split_frontmatter(query)
    if not frontmatter:
        return query
    # If the query starts with frontmatter of its own, the two form one block.
    separator = "" if query.startswith(_PREFIX) else "\n"
    return f"{frontmatter}{separator}{query}"


def _dump_frontmatter(meta: dict[str, Any]) -> str:
    dumped = yaml.safe_dump(
        {key: meta[key] for key in _STORE_KEYS if key in meta},
        default_flow_style=False,
        allow_unicode=True,
        sort_keys=False,
    ).rstrip("\n")
    return "".join(
        f"{_PREFIX} {line}\n" if line else f"{_PREFIX}\n"
        for line in dumped.splitlines()
    )


def _build_content(meta: dict[str, Any], query: str) -> str:
    return _join(_dump_frontmatter(meta), query)


def _title_of(meta: dict[str, Any], path: Path) -> str:
    title = meta.get(_TITLE_KEY)
    return str(title) if title not in (None, "") else path.stem


def _order_of(meta: dict[str, Any]) -> int | None:
    order = meta.get(_ORDER_KEY)
    return order if isinstance(order, int) and not isinstance(order, bool) else None


def _section_of(meta: dict[str, Any]) -> str | None:
    section = meta.get(_SECTION_KEY)
    if section in (None, ""):
        return None
    return str(section).strip() or None


def _section_rank(section: str | None, section_order: list[str]) -> tuple[int, str]:
    """Sections from *section_order* come first, in that order, then all other
    sections alphabetically, and the examples without a section last."""
    if section is None:
        return (2, "")
    if section in section_order:
        return (0, f"{section_order.index(section):09d}")
    return (1, section.casefold())


def _sort_key(
    meta: dict[str, Any], path: Path, section_order: list[str]
) -> tuple[tuple[int, str], bool, int, str]:
    """Sort by section, then by `order` ascending, unordered examples last,
    ties by filename."""
    order = _order_of(meta)
    return (
        _section_rank(_section_of(meta), section_order),
        order is None,
        order or 0,
        path.name,
    )


def name_of(path: Path) -> str:
    """The display name for an example file: its frontmatter `title` or, failing
    that, the filename stem."""
    meta, _, _ = _split_frontmatter(path.read_text())
    return _title_of(meta, path)


class ExampleStore:
    """Filesystem-backed store for per-endpoint example queries."""

    def __init__(self, base_dir: Path) -> None:
        self._base_dir = base_dir

    def _slug_dir(self, slug: str) -> Path:
        slug_dir = (self._base_dir / slug).resolve()
        if not slug_dir.is_relative_to(self._base_dir):
            raise ValueError("Invalid slug")
        return slug_dir

    def _find_by_name(self, slug_dir: Path, name: str) -> Path | None:
        if not slug_dir.is_dir():
            return None
        for path in sorted(slug_dir.glob("*.rq")):
            if name_of(path) == name:
                return path
        return None

    def _next_filename(self, slug_dir: Path) -> str:
        """Return the next free enumerated filename, e.g. `example-003.rq`."""
        highest = 0
        for path in slug_dir.glob("example-*.rq"):
            m = _ENUMERATED_RE.match(path.stem)
            if m:
                highest = max(highest, int(m.group(1)))
        return f"example-{highest + 1:03d}.rq"

    def count(self) -> int:
        """Total number of example queries across all endpoints."""
        if not self._base_dir.is_dir():
            return 0
        return sum(1 for _ in self._base_dir.glob("*/*.rq"))

    def list(
        self, slug: str, section_order: list[str] | None = None
    ) -> list[tuple[str, str, int | None, str | None]]:
        """Return (name, query, order, section) tuples for an endpoint, sorted
        by section (see `_section_rank`) and `order`, or [] if the endpoint has
        none."""
        slug_dir = self._slug_dir(slug)
        if not slug_dir.is_dir():
            return []
        examples = []
        for path in sorted(slug_dir.glob("*.rq")):
            meta, _, body = _split_frontmatter(path.read_text())
            key = _sort_key(meta, path, section_order or [])
            examples.append((key, _title_of(meta, path), body, meta))
        examples.sort(key=lambda e: e[0])
        return [
            (name, body, _order_of(meta), _section_of(meta))
            for _, name, body, meta in examples
        ]

    def create(
        self,
        slug: str,
        name: str,
        query: str,
        order: int | None = None,
        section: str | None = None,
    ) -> None:
        """Create a new example. Raises FileExistsError if *name* is taken."""
        slug_dir = self._slug_dir(slug)
        if self._find_by_name(slug_dir, name) is not None:
            raise FileExistsError(name)
        slug_dir.mkdir(parents=True, exist_ok=True)
        meta: dict[str, Any] = {_TITLE_KEY: name}
        if section:
            meta[_SECTION_KEY] = section
        if order is not None:
            meta[_ORDER_KEY] = order
        (slug_dir / self._next_filename(slug_dir)).write_text(
            _build_content(meta, query)
        )

    def update(
        self,
        slug: str,
        name: str,
        query: str,
        order: int | None | _Unset = UNSET,
        section: str | None | _Unset = UNSET,
    ) -> None:
        """Overwrite an existing example's query. The metadata is preserved
        verbatim unless *order* or *section* is given, in which case that key
        is set (or removed, when None) and the rest is kept.
        Raises FileNotFoundError if *name* does not exist."""
        slug_dir = self._slug_dir(slug)
        path = self._find_by_name(slug_dir, name)
        if path is None:
            raise FileNotFoundError(name)
        meta, frontmatter_raw, _ = _split_frontmatter(path.read_text())
        if isinstance(order, _Unset) and isinstance(section, _Unset):
            path.write_text(_join(frontmatter_raw, query))
            return
        meta.setdefault(_TITLE_KEY, _title_of(meta, path))
        for key, value in ((_ORDER_KEY, order), (_SECTION_KEY, section)):
            if isinstance(value, _Unset):
                continue
            if value in (None, ""):
                meta.pop(key, None)
            else:
                meta[key] = value
        path.write_text(_build_content(meta, query))

    def reorder(self, slug: str, items: list[tuple[str, str | None | _Unset]]) -> None:
        """Assign `order` 1..n to the named examples, in the given order. Each
        item is a (name, section) pair; the section is set (or removed, when
        None) unless it is `UNSET`. Examples not listed are left untouched, so
        send the complete list to get a fully predictable ordering. Raises
        FileNotFoundError for an unknown name; nothing is written unless every
        name resolves."""
        slug_dir = self._slug_dir(slug)
        paths = []
        for name, _ in items:
            path = self._find_by_name(slug_dir, name)
            if path is None:
                raise FileNotFoundError(name)
            paths.append(path)
        for position, (path, (_, section)) in enumerate(zip(paths, items), start=1):
            meta, _, body = _split_frontmatter(path.read_text())
            meta.setdefault(_TITLE_KEY, _title_of(meta, path))
            meta[_ORDER_KEY] = position
            if section in (None, ""):
                meta.pop(_SECTION_KEY, None)
            elif not isinstance(section, _Unset):
                meta[_SECTION_KEY] = section
            path.write_text(_build_content(meta, body))

    def delete(self, slug: str, name: str) -> None:
        """Delete an existing example. Raises FileNotFoundError if absent."""
        slug_dir = self._slug_dir(slug)
        path = self._find_by_name(slug_dir, name)
        if path is None:
            raise FileNotFoundError(name)
        path.unlink()
