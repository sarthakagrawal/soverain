import argparse
import hashlib
import json
import re
from pathlib import Path


def digest(data):
    return hashlib.sha256(data).hexdigest()


def rn(text, tags=()):
    # {<Nested phrases preserve the exact reading order. Validation uses the canonical counter. ^invariant>}
    text = text.replace('{<', '⟦').replace('>}', '⟧').replace('^', '＾')
    words = text.split()
    chunks = [' '.join(words[i:i + 12]) for i in range(0, len(words), 12)] or ['']
    if len(chunks) == 1:
        return '{<' + chunks[0] + ''.join(' ^' + tag for tag in tags) + '>}'
    nodes = ['{<' + part + '> }'.replace('> }', '>}') for part in chunks]
    while len(nodes) + len(tags) > 15:
        nodes = ['{<' + ' '.join(nodes[i:i + 14]) + '>}' for i in range(0, len(nodes), 14)]
    return '{<' + ' '.join(nodes) + ''.join(' ^' + tag for tag in tags) + '>}'


def document(text, tags=()):
    return '#!renown/1.1\n\n' + rn(text, tags) + '\n'


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--inputs', required=True)
    p.add_argument('--bibliography', required=True)
    p.add_argument('--destination', required=True)
    args = p.parse_args()
    root = Path(args.destination).resolve()
    if root.exists():
        raise SystemExit('Refusing to replace an existing package')
    root.mkdir(parents=True)
    for name in ['inputs', 'master-sources', 'rags', 'packets', 'portraits', 'decisions', 'evidence', 'project']:
        (root / name).mkdir()
    source = Path(args.inputs).read_bytes()
    supplied = json.loads(source)
    bibliography = Path(args.bibliography).read_bytes()
    archived = {'supplied-instructions.json': source, 'bibliography.json': bibliography}
    clarification = next((a['answers']['suggestion_boundary']['answers'][0] for a in supplied if 'suggestion_boundary' in a.get('answers', {})), '')
    html_at = clarification.lower().find('<!doctype html>')
    if html_at >= 0:
        archived['supplied-bibliography.html'] = clarification[html_at:].encode()
    manifest = []
    for name, data in archived.items():
        file = root / 'inputs' / name
        file.write_bytes(data)
        file.chmod(0o444)
        manifest.append({'path': 'inputs/' + name, 'sha256': digest(data), 'bytes': len(data), 'interpretation': False})
    (root / 'inputs/manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    plan = next(a for a in supplied if a.get('text', '').startswith('PLEASE IMPLEMENT THIS PLAN:'))
    plan_text = plan['text'].split('PLEASE IMPLEMENT THIS PLAN:', 1)[1].strip()
    original = next(a for a in supplied if a.get('text', '').startswith('I want to use the renown'))
    (root / 'inputs/approved-plan.txt').write_text(plan_text + '\n')
    (root / 'inputs/original-project-request.txt').write_text(original['text'] + '\n')
    records = []
    section = 'Outcome and ownership'
    for paragraph in re.split(r'\n\s*\n', plan_text):
        paragraph = paragraph.strip()
        if paragraph.startswith('#'):
            section = paragraph.lstrip('# ').strip()
            continue
        for item in re.split(r'\n(?=- )', paragraph):
            item = item.strip().removeprefix('- ')
            if item:
                records.append({'id': f'R{len(records)+1:03}', 'section': section, 'text': item,
                                'origin': 'user-approved-plan', 'source': {'path': 'inputs/approved-plan.txt', 'quote': item},
                                'state': 'specified', 'tests': [], 'implementation': [], 'unresolved': []})
    extras = [
        ('Prior instructions', 'Preserve the original titles, pairings, anchors, focus statements, and four modules from the original project request as editable starting material.'),
        ('Prior instructions', 'The author writes all original manuscript content. AI proposes separate attributed files, and acceptance preserves their origin.'),
        ('Prior instructions', 'The source corpus includes the author’s own writing across identities. Other authors’ works are source material, never examples of the author’s voice.'),
        ('Prior instructions', 'Inspect Shore, Athena, SVRN3, bshown, and shell vibes as prior art. Distinguish shipped capability, candidate implementation, proposal, and missing feature.'),
        ('Prior instructions', 'Explore recommendations for people whose ideas strongly agree or disagree with the author, with evidence and explicit uncertainty.'),
        ('Prior instructions', 'Record ambitions for networked paratext, wiki as art, epic mystery, self-reference, and multiple literary experiences as aspirations tested through experience.'),
        ('Prior instructions', 'Aspirational influences include Sophie’s World, Blake Crouch, LightHaven, the Bible, and Nabokov. Do not infer beliefs or certify aesthetic superiority.'),
        ('Prior instructions', 'The supplied clarification ends with an unfinished phrase. Preserve it without completing an unstated instruction.'),
    ]
    for section, text in extras:
        records.append({'id': f'R{len(records)+1:03}', 'section': section, 'text': text,
                        'origin': 'assistant-normalization-of-user-input', 'source': {'path': 'inputs/supplied-instructions.json', 'locator': 'original request or suggestion_boundary response'},
                        'state': 'specified', 'tests': [], 'implementation': [], 'unresolved': []})
    sections = list(dict.fromkeys(r['section'] for r in records))
    sources = []
    for index, section in enumerate(sections):
        subset = [r for r in records if r['section'] == section]
        nodes = [rn(r['id'] + '. ' + r['text'], ('requirement',)) for r in subset]
        while len(nodes) > 9:
            nodes = ['{<' + '\n'.join(nodes[i:i+9]) + '>}' for i in range(0, len(nodes), 9)]
        source_path = f'master-sources/{index+1:02}.rn'
        # {<The master has one native sequence per section; children carry the requirement statements. ^contract>}
        heading = rn(section + '.', ('context',))
        content = '#!renown/1.1\n\n{<' + heading + '\n' + '\n'.join(nodes) + ' ^instruction>}\n'
        (root / source_path).write_text(content)
        sources.append({'path': source_path, 'section': section})
        for r in subset:
            r['specification'] = {'path': source_path, 'requirement': r['id']}
            r['unresolved'] = ['Implementation and independent acceptance evidence are required.']
    vocab = {
        'requirement': 'A binding requirement inherited from the recorded user instructions.',
        'context': 'The parent context necessary to understand a nested statement.',
        'instruction': 'An instruction governing work within the authorized task.',
        'evidence': 'An observation linked to its source and verification state.',
        'hypothesis': 'A tentative interpretation awaiting confirming or correcting evidence.',
        'objective': 'An operational objective; it is not an observation or private motive.',
        'correction': 'An explicit correction preserving the earlier statement and its source.',
        'constraint': 'A boundary that every task inheriting this statement must respect.',
        'definition': 'A definition that supplies the meaning of a referenced rag.',
        'decision': 'A recorded choice with its author, evidence, and affected requirements.',
        'pending': 'A required fact, action, or choice for which evidence is not available.',
        'provenance': 'The recorded origin and transformation history of a contribution.',
        'scope': 'The exact resources, operations, principal, parent, and outputs authorized for a task.',
        'portrait': 'A revisable model separating observations, hypotheses, objectives, and corrections.',
        'source': 'Source material retained independently from an interpretation of that material.',
    }
    for name, meaning in vocab.items():
        (root / 'rags' / (name + '.rn')).write_text('#!renown/1.1\n\n# ' + name + '\n\n' + rn(meaning, ('definition',)) + '\n')
    (root / 'requirements.json').write_text(json.dumps(records, ensure_ascii=False, indent=2) + '\n')
    (root / 'assembly.json').write_text(json.dumps({'schema': 'midian-assembly/1', 'title': 'Midian master brief', 'sources': sources, 'requirements': len(records)}, indent=2) + '\n')
    entries = json.loads(bibliography)['body']['entries']
    (root / 'project/bibliography.json').write_text(json.dumps({'schema': 'midian-bibliography/1', 'source': 'inputs/bibliography.json', 'sourceSha256': digest(bibliography), 'entries': entries}, ensure_ascii=False, indent=2) + '\n')
    original_portrait = [
        ('The author is creating Midian: twenty paired essays, MDAYN, and a separate prologue.', 'evidence'),
        ('The author wants continuous dictation, original reading, explicit feedback, and portable versioned prompts.', 'evidence'),
        ('The author prioritizes system readiness and retains manuscript acceptance authority.', 'evidence'),
        ('The author’s professional trajectory from capabilities through safety to policy is self-reported.', 'evidence'),
        ('The bibliography contains both author selections and assistant proposals; these have different evidential weight.', 'constraint'),
        ('The supplied bibliography’s characterization of reading habits is an assistant hypothesis, not confirmed biography.', 'hypothesis'),
        ('Preserve voice across technical rigor, personal narrative, institutional analysis, and aesthetic exploration.', 'objective'),
        ('Learning from silence or unaccepted AI prose would misrepresent the author’s writing.', 'constraint'),
        ('No new explicit corrections have been collected by this package.', 'pending'),
    ]
    agent_portrait = [
        ('This preparation session acts as a trusted controller for packaging and runtime verification.', 'evidence'),
        ('It runs in Codex on macOS; that is not native Landlock containment.', 'evidence'),
        ('Executing orchestrators and workers must run on Hetzner after successful native containment checks.', 'constraint'),
        ('The objective is a reviewable system reflecting recorded author choices and uncertain evidence.', 'objective'),
        ('Do not confuse structural validity, model confidence, factual truth, usefulness, or literary quality.', 'constraint'),
        ('The exact underlying model identifier is unavailable to this preparation session.', 'pending'),
        ('Each delegated task records its own caller model and agent model using local evidence.', 'instruction'),
        ('No independent substantive review has yet accepted this package.', 'pending'),
    ]
    for name, items in [('author', original_portrait), ('agent', agent_portrait)]:
        content = '#!renown/1.1\n\n' + '\n\n'.join(rn(t, (tag, 'portrait')) for t, tag in items) + '\n'
        (root / 'portraits' / (name + '.rn')).write_text(content)
    decisions = []
    for ident, question, experiment, affected in [
        ('suggestions', 'Suggestions beside the passage or in a separate review inbox?', 'writing-desk', ['suggestion placement', 'interruption tolerance']),
        ('structure', 'Which visible Renown structure helps writing without interrupting capture?', 'writing-desk', ['navigation', 'rag visibility']),
        ('assistance', 'Which suggested phrases, questions, sections, or research additions are useful?', 'writing-desk', ['learning', 'suggestion types']),
        ('reading', 'Source-first reading or linked exploration?', 'reading-exploration', ['original passages', 'navigation']),
        ('distance', 'Which conceptual distances yield useful reading?', 'reading-exploration', ['distance representation', 'usefulness threshold']),
        ('lenses', 'Which registers improve comprehension or composition?', 'reading-exploration', ['registers', 'delivery modes']),
    ]:
        decisions.append({'id': ident, 'uncertainty': question, 'experiment': experiment, 'observations': [], 'authorChoice': None, 'affectedRequirements': affected, 'implementationBranch': None, 'onNeither': 'Build the smallest targeted revision from explicit feedback.'})
    (root / 'decisions/tree.json').write_text(json.dumps({'schema': 'midian-decisions/1', 'nodes': decisions}, indent=2) + '\n')
    (root / 'decisions/tree.rn').write_text('#!renown/1.1\n\n' + '\n\n'.join(rn(d['id'] + ': ' + d['uncertainty'] + ' The author’s trial is pending.', ('decision', 'pending')) for d in decisions) + '\n')
    (root / 'fresh-session.rn').write_text(document('Open master.rnd through canonical Renown exports. Verify inputs and the frozen revision. Read the requirement map and runtime evidence. Preserve author writing. Complete native runtime admission before executing agents. Build both blind prototypes, obtain fresh reviews, and offer the comparison lab. Record actual author choices. Compile the final implementation brief only from those choices. Unanswered decisions remain explicit.', ('instruction',)))
    for name in ['approved-plan.txt', 'original-project-request.txt']:
        file = root / 'inputs' / name
        data = file.read_bytes()
        manifest.append({'path': 'inputs/' + name, 'sha256': digest(data), 'bytes': len(data), 'interpretation': False})
        file.chmod(0o444)
    (root / 'inputs/manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(json.dumps({'requirements': len(records), 'sections': len(sections), 'bibliographyEntries': len(entries), 'destination': str(root)}))


if __name__ == '__main__':
    main()
