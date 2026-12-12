"""Make the Supabase setup scripts work on databases that already have
older copies of the tables.

`create table if not exists` leaves an existing table untouched, so if an
earlier setup made `public.jobs` without, say, `created_at`, every later
index, rule or trigger that uses that column fails. This script writes an
`alter table … add column if not exists …` line for every column, right
after each `create table if not exists` block, so missing columns are
added and existing data is kept.

Run after editing a table in supabase/*.sql:  python3 tools/sql_backfill.py
"""
import re
import sys
from pathlib import Path

FILES = ['supabase/schema.sql', 'supabase/site-schema.sql']
MARK = '-- (older copies of this table get any missing columns)'
SKIP_FIRST = {'primary', 'unique', 'constraint', 'foreign', 'check', 'exclude'}


def split_top(body):
    parts, depth, cur, quote = [], 0, '', False
    for ch in body:
        if ch == "'":
            quote = not quote
        if not quote:
            if ch == '(':
                depth += 1
            elif ch == ')':
                depth -= 1
            elif ch == ',' and depth == 0:
                parts.append(cur)
                cur = ''
                continue
        cur += ch
    parts.append(cur)
    return parts


def strip_comments(s):
    return '\n'.join(re.sub(r'--.*$', '', line) for line in s.splitlines())


def backfill(sql):
    # drop blocks written by an earlier run, so this is repeatable
    sql = re.sub(r'\n' + re.escape(MARK) + r'\n(?:alter table [\w.]+ add column if not exists [^\n]+\n)+', '\n', sql)
    out, pos = [], 0
    pat = re.compile(r'create table if not exists (public\.\w+) \((.*?)\n\);\n', re.S)
    for m in pat.finditer(sql):
        table, body = m.group(1), strip_comments(m.group(2))
        adds = []
        for col in split_top(body):
            col = ' '.join(col.split())
            if not col:
                continue
            name = col.split()[0]
            if name.lower() in SKIP_FIRST or 'primary key' in col.lower():
                continue
            # rows that already exist can't satisfy NOT NULL without a fixed default
            if 'default' not in col.lower() or 'default auth.' in col.lower():
                col = re.sub(r'\bnot null\b\s*', '', col, flags=re.I).strip()
            if re.search(r'\bunique\b', col, re.I):  # existing rows may repeat
                col = re.sub(r'\s*\bunique\b', '', col, flags=re.I)
            adds.append(f'alter table {table} add column if not exists {col};')
        out.append(sql[pos:m.end()])
        if adds:
            out.append(MARK + '\n' + '\n'.join(adds) + '\n')
        pos = m.end()
    out.append(sql[pos:])
    return ''.join(out)


if __name__ == '__main__':
    root = Path(__file__).resolve().parent.parent
    for f in FILES:
        p = root / f
        p.write_text(backfill(p.read_text()))
        print('updated', f)
    sys.exit(0)
