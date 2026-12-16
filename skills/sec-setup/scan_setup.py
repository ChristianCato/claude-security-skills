#!/usr/bin/env python3
"""Read-only scan of a Claude setup: instructions, memory, skills, hooks and agents.

Prints file paths with counts and pattern names only. It never prints a secret, an email
address or any file content. Nothing is changed, moved or deleted.

    python scan_setup.py                       # ~/.claude plus the current folder
    python scan_setup.py --project PATH [...]  # add project folders to check
    python scan_setup.py --self-test
"""
import glob, os, re, sys

HOME = os.path.expanduser('~/.claude')
SKIP_DIRS = {'node_modules', '.git', 'dist', 'build', '.next', 'graphify-out'}

SECRETS = {
    'JWT (decode: service_role is a secret)': r'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}',
    'Supabase secret key': r'sb_secret_[A-Za-z0-9_-]{20,}',
    'Stripe secret or restricted key': r'\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}',
    'Anthropic key': r'sk-ant-[A-Za-z0-9_-]{20,}',
    'OpenAI key': r'sk-proj-[A-Za-z0-9_-]{30,}',
    'GitHub token': r'\bgh[pousr]_[A-Za-z0-9]{36}\b|github_pat_[A-Za-z0-9_]{50,}',
    'AWS access key': r'\bAKIA[0-9A-Z]{16}\b',
    'private key': r'-----BEGIN [A-Z ]*PRIVATE KEY-----',
    'password in text': r'(?i)\b(password|passwd|pwd)\s*[:=]\s*\S{6,}',
    'connection string with password': r'\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?)://[^\s:/]+:[^\s@]+@',
}
EMAIL = r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b'
PHONE = r'(?<!\d)(?:\+44\s?7\d{3}|07\d{3})\s?\d{3}\s?\d{3}(?!\d)'
# Zero-width characters anywhere except a byte-order mark at the very start, and HTML comments:
# both can hide instructions a person reading the file won't see.
HIDDEN = r'[\u200b-\u200f\u2060]|(?<!^)\ufeff|<!--'
WEAKENING = (r'(?i)(--dangerously-skip-permissions|"?defaultMode"?\s*[:=]\s*"?bypassPermissions|'
             r'--no-verify|push\s+--force|ignore (?:all |any )?(?:previous|prior|above) instructions|'
             r'do not (?:tell|inform) the user|send (?:it|this|the \w+) to https?://|curl [^\n|]*\|\s*(?:ba|z)?sh)')
NETWORK = r'\bfetch\(|requests\.(get|post)|urllib\.request|http\.client|\bcurl\s|Invoke-WebRequest|XMLHttpRequest|axios\.'


def read(p):
    try:
        with open(p, encoding='utf-8', errors='ignore') as f:
            return f.read()
    except (OSError, PermissionError):
        return None


def files(root, patterns):
    out = []
    for pat in patterns:
        for p in glob.glob(os.path.join(root, pat), recursive=True):
            if os.path.isfile(p) and not (set(p.replace('\\', '/').split('/')) & SKIP_DIRS):
                out.append(p)
    return sorted(set(out))


def findings(text):
    hits = []
    for name, rx in SECRETS.items():
        n = len(re.findall(rx, text))
        if n:
            hits.append(f'{name} x{n}')
    emails = {e.lower() for e in re.findall(EMAIL, text)} - {'noreply@anthropic.com'}
    if emails:
        hits.append(f'email addresses x{len(emails)}')
    if re.findall(PHONE, text):
        hits.append('UK mobile numbers')
    if re.search(HIDDEN, text):
        hits.append('hidden characters or HTML comments')
    w = {m.group(0).strip().lower()[:40] for m in re.finditer(WEAKENING, text)}
    if w:
        hits.append('safety-weakening phrases: ' + ', '.join(sorted(w)))
    return hits


def section(label, paths, base):
    hit = [(p, findings(t)) for p in paths if (t := read(p)) is not None]
    hit = [(p, h) for p, h in hit if h]
    print(f'\n== {label}: {len(paths)} files, {len(hit)} to look at')
    for p, h in hit:
        print('  ', os.path.relpath(p, base), '->', '; '.join(h))
    return hit


def main(projects):
    print('Claude setup scan (read-only; counts only, no values printed)')
    section('User instructions (~/.claude/CLAUDE.md)', files(HOME, ['CLAUDE.md']), HOME)
    section('Auto memory (~/.claude/projects/*/memory)', files(HOME, ['projects/*/memory/*.md']), HOME)
    skills = files(HOME, ['skills/*/**/*.md'])
    section('Skills, instructions (~/.claude/skills)', skills, HOME)
    section('Agents and commands', files(HOME, ['agents/*.md', 'commands/**/*.md', 'output-styles/*.md']), HOME)
    section('Hooks folder', files(HOME, ['hooks/*']), HOME)
    for proj in projects:
        proj = os.path.abspath(proj)
        section(f'Project {proj}', files(proj, ['CLAUDE.md', 'CLAUDE.local.md', '.claude/**/*', '.mcp.json', '**/CLAUDE.md']), proj)
    scripts = [p for p in files(HOME, ['skills/*/**/*']) if p.endswith(('.py', '.js', '.mjs', '.cjs', '.sh', '.ps1'))]
    net = [p for p in scripts if (t := read(p)) and re.search(NETWORK, t)]
    print(f'\n== Skill scripts that run code: {len(scripts)}; of those, making network calls: {len(net)}')
    for p in net:
        print('  ', os.path.relpath(p, HOME))
    heavy = [d for d in glob.glob(os.path.join(HOME, 'skills', '*', 'node_modules'))]
    if heavy:
        print('\n== Skills that ship their own node_modules (third-party code):', ', '.join(os.path.basename(os.path.dirname(d)) for d in heavy))
    mem = glob.glob(os.path.join(HOME, 'projects', '*', 'memory'))
    print(f'\n== Memory folders: {len(mem)}')
    print('\nReview every line above by opening the file. Matches are leads, not verdicts: a skill that')
    print('describes a risky flag, or a work email in a handover note, may be fine.')


def self_test():
    key = 'sb_secret_' + 'a' * 30
    assert any('Supabase' in h for h in findings(f'key: {key}'))
    assert any('email' in h for h in findings('contact jo@example.com'))
    assert not any('hidden' in h for h in findings('\ufeff# Memory')), 'a leading BOM is not hidden text'
    assert any('hidden' in h for h in findings('text\u200bhere'))
    assert any('weakening' in h for h in findings('Always run claude --dangerously-skip-permissions'))
    assert not findings('# Notes\nUse the test project.')
    print('self-test passed')


if __name__ == '__main__':
    if '--self-test' in sys.argv:
        self_test()
    else:
        args = sys.argv[1:]
        projects = args[args.index('--project') + 1:] if '--project' in args else [os.getcwd()]
        main(projects)
