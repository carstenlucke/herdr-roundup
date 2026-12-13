#!/bin/sh
# Takes the two terminal screens scripts/preview.py draws in a diff pane: hunk and lazygit on the
# made-up repo the pictures are about (atlas-search-filters: three files modified, two new, as the
# side panel lists them), each in a 76 x 50 tmux window, kept with `tmux capture-pane -p -e` as
# scripts/preview-hunk.ansi and scripts/preview-lazygit.ansi. Run it only when a tool's look or
# the made-up change should be taken again; commit the two files. Needs git, tmux, hunk, lazygit.
# The tools run with their own defaults: no git config of the person, and lazygit on a config
# folder of its own (no update notice or check, no tips; the selected row in a blue that the
# layout's graphite theme leaves readable: lazygit's own is the terminal's blue under light text).
set -eu
cd "$(dirname "$0")/.."
out=$PWD/scripts
tmp=$(mktemp -d)
sock=roundup-preview-$$
trap 'tmux -L "$sock" kill-server 2>/dev/null || true; rm -rf "$tmp"' EXIT
repo=$tmp/atlas-search-filters
mkdir -p "$repo/src/search" "$repo/src/ui" "$repo/test" "$tmp/lazygit"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
g() { git -C "$repo" -c user.name="Robin Example" -c user.email=robin@example.invalid -c commit.gpgsign=false "$@"; }

g init -q -b main
cat > "$repo/src/search/index.ts" <<'EOF'
export interface Hit {
  id: string;
  title: string;
  brand: string;
  [field: string]: string;
}

export interface Index {
  find(q: string, filters?: Record<string, string[]>): Promise<Hit[]>;
}
EOF
cat > "$repo/src/search/facets.ts" <<'EOF'
import type { Hit } from "./index";

export type Facets = Map<string, Map<string, number>>;

function bump(counts: Facets, field: string, value: string) {
  const m = counts.get(field) ?? new Map();
  m.set(value, (m.get(value) ?? 0) + 1);
  counts.set(field, m);
}

export function facetCounts(hits: Hit[]): Facets {
  const counts: Facets = new Map();
  for (const hit of hits) bump(counts, "brand", hit.brand);
  return counts;
}
EOF
cat > "$repo/src/search/query.ts" <<'EOF'
import type { Index } from "./index";
import { facetCounts } from "./facets";

export async function search(index: Index, q: string, filters = {}) {
  const hits = await index.find(q, filters);
  const facets = facetCounts(hits);
  for (const [field, counts] of facets) {
    if (counts.size === 0) facets.delete(field);
  }
  return { hits, facets };
}
EOF
cat > "$repo/src/ui/ResultsHeader.tsx" <<'EOF'
import type { Facets } from "../search/facets";

interface Props {
  total: number;
  facets: Facets;
}

export function ResultsHeader({ total }: Props) {
  return (
    <header className="results-header">
      <h2>{total} results</h2>
      <p className="hint">No filters yet.</p>
    </header>
  );
}
EOF
g add -A
g commit -qm "Search endpoint with brand counts"
g checkout -q -b search-filters

cat > "$repo/src/search/facets.ts" <<'EOF'
import type { Hit } from "./index";

export type Facets = Map<string, Map<string, number>>;
export type Filters = Record<string, string[]>;

function bump(counts: Facets, field: string, value: string) {
  const m = counts.get(field) ?? new Map();
  m.set(value, (m.get(value) ?? 0) + 1);
  counts.set(field, m);
}

// Every field asked for gets a map, also one without a hit:
// the chips above the results show it at zero.
export function facetCounts(hits: Hit[], fields: string[]): Facets {
  const counts: Facets = new Map(fields.map((f) => [f, new Map()]));
  for (const hit of hits) {
    for (const f of fields) {
      const value = hit[f];
      if (typeof value === "string") bump(counts, f, value);
    }
  }
  return counts;
}

// A hit passes when each filtered field holds one of its values.
export function matches(hit: Hit, filters: Filters): boolean {
  return Object.entries(filters).every(([field, values]) => {
    if (!values.length) return true;
    return values.includes(String(hit[field]));
  });
}

export function activeCount(filters: Filters): number {
  const set = Object.values(filters).filter((v) => v.length);
  return set.length;
}
EOF
cat > "$repo/src/search/query.ts" <<'EOF'
import type { Index } from "./index";
import { facetCounts, type Filters } from "./facets";

export interface Options { facets?: string[] }

export async function search(index: Index, q: string, filters: Filters = {}, opts: Options = {}) {
  const hits = await index.find(q, filters);
  const fields = opts.facets ?? Object.keys(filters);
  // Empty maps stay: the chips show a field with no hits at zero.
  const facets = facetCounts(hits, fields);
  return { hits, facets };
}
EOF
cat > "$repo/src/ui/ResultsHeader.tsx" <<'EOF'
import type { Facets, Filters } from "../search/facets";
import { FilterChip } from "./FilterChip";

interface Props {
  total: number;
  facets: Facets;
  filters: Filters;
  onToggle(field: string, value: string): void;
}

export function ResultsHeader({ total, facets, filters, onToggle }: Props) {
  return (
    <header className="results-header with-chips">
      <h2>{total.toLocaleString()} results</h2>
      <div className="chips">
        {[...facets].map(([field, counts]) => (
          <FilterChip key={field}
            field={field}
            counts={counts}
            active={filters[field] ?? []}
            onToggle={onToggle}
          />
        ))}
      </div>
    </header>
  );
}
EOF
cat > "$repo/src/ui/FilterChip.tsx" <<'EOF'
interface Props {
  field: string;
  counts: Map<string, number>;
  active: string[];
  onToggle(field: string, value: string): void;
}

export function FilterChip({ field, counts, active, onToggle }: Props) {
  return (
    <fieldset className="chip">
      <legend>{field}</legend>
      {[...counts].map(([value, n]) => (
        <button key={value} aria-pressed={active.includes(value)} onClick={() => onToggle(field, value)}>
          {value} <span>{n}</span>
        </button>
      ))}
    </fieldset>
  );
}
EOF
cat > "$repo/test/facets.test.ts" <<'EOF'
import { expect, test } from "vitest";
import { facetCounts } from "../src/search/facets";

test("an empty hit list keeps its facets", () => {
  expect(facetCounts([], ["brand"])).toEqual(
    new Map([["brand", new Map()]]));
});
EOF

# The numbers the side panel shows for the three modified files.
want="24	3	src/search/facets.ts
7	6	src/search/query.ts
17	5	src/ui/ResultsHeader.tsx"
[ "$(g diff --numstat)" = "$want" ] || { echo "preview-diff.sh: the change is not the one the side panel shows:" >&2; g diff --numstat >&2; exit 1; }

cat > "$tmp/lazygit/config.yml" <<'EOF'
disableStartupPopups: true
update:
  method: never
gui:
  showRandomTip: false
  theme:
    selectedLineBgColor: ['#2f3d52']
EOF

# take <name> <seconds> <keys…> -- <program…>: the program in a 76 x 50 window, the keys sent one
# by one once it has drawn, the screen kept.
take() {
  name=$1 wait=$2; shift 2
  keys=
  while [ "$1" != -- ]; do keys="$keys $1"; shift; done
  shift
  tmux -L "$sock" -f /dev/null new-session -d -x 76 -y 50 -c "$repo" \
    env TERM=xterm-256color COLORTERM=truecolor GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 \
    HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 "$@"
  sleep "$wait"
  for k in $keys; do tmux -L "$sock" send-keys "$k"; sleep 0.4; done
  sleep 1
  tmux -L "$sock" capture-pane -p -e > "$out/preview-$name.ansi"
  tmux -L "$sock" kill-server
}
take hunk 4 -- hunk diff
# Down three times: from the root over src and search to facets.ts, the file the side panel has selected.
take lazygit 4 j j j -- lazygit --use-config-dir "$tmp/lazygit"
wc -l "$out/preview-hunk.ansi" "$out/preview-lazygit.ansi"
