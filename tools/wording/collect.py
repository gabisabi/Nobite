"""
Step 1: puts the message collections listed in docs/WORDING.md into one file, texts.jsonl.
Each line: [part, collection, 1 = scam / 0 = honest, text].

    python3 -I tools/wording/collect.py <folder with the downloaded files>

"held" (4 of 10 messages) is never used for training, only to measure at the end. Messages
that begin alike land in the same part, so near-copies cannot make the result look better.
"""
import csv, json, sys, zlib
import pandas as pd

csv.field_size_limit(10**9)
FOLDER = sys.argv[1]
MOST = 6000  # per collection and part, so that no collection drowns the others


def held(key):
    return zlib.crc32(key.encode('utf8', 'replace')) % 10 < 4


def rows(name):
    return csv.DictReader(open(f'{FOLDER}/{name}.csv', encoding='utf8', errors='replace'))


count = {}
out = open(f'{FOLDER}/texts.jsonl', 'w')


def put(source, label, text, is_held=None):
    text = str(text)[:12000]
    if len(text) < 15:
        return
    if is_held is None:
        is_held = held(' '.join(text.split())[:40].lower())
    part = 'held' if is_held else 'dev'
    count[source, label, part] = count.get((source, label, part), 0) + 1
    out.write(json.dumps([part, source, label, text]) + '\n')


texts, mails = {True: [], False: []}, {True: [], False: []}
for name in ('sms', 'sms_train'):
    for row in rows(name):
        if row['label'] != 'spam' and row['origin'] != 'translated':  # adverts are a nuisance, not a scam
            texts[held(row['text'][:40].lower())].append(('sms-' + row['origin'], int(row['label'] == 'scam'), row['text']))
for name in ('CEAS_08', 'Nazario', 'Nigerian_Fraud', 'SpamAssasin', 'TREC_07', 'Nazario_5'):
    for row in rows(name):
        label = int(row['label'] or 0)
        if label and name in ('CEAS_08', 'TREC_07', 'SpamAssasin', 'Nazario_5'):  # adverts, or already in Nazario
            continue
        subject = row['subject'] or ''
        mails[held(subject[:40].lower())].append((name, label, subject + '\n\n' + (row['body'] or '')[:60000]))
for is_held in (False, True):
    for source, label, text in texts[is_held]:
        put(source, label, text, is_held)
    for source, label, text in mails[is_held]:
        if count.get((source, label, 'held' if is_held else 'dev'), 0) <= MOST:
            put(source, label, text, is_held)

seen = set()
for name in ('train', 'test', 'validation'):
    for line in open(f'{FOLDER}/davey_{name}.jsonl'):
        row = json.loads(line)
        if row['body'][:80] not in seen:
            seen.add(row['body'][:80])
            put('davey', row['label'], row['subject'] + '\n\n' + row['body'], held(row['template_id']))
for line in open(f'{FOLDER}/infosec.jsonl'):
    row = json.loads(line)
    put('infosec', row['label_int'], row['text'])
for line in open(f'{FOLDER}/dark.jsonl'):
    row = json.loads(line)
    put('dark', int(row['label'] == 'phishing'), row['subject'] + '\n\n' + row['body'])
table = pd.read_csv(f'{FOLDER}/llmgen.csv', encoding='utf-8-sig').drop_duplicates('content')
for text, label in zip(table.content, table.label):
    put('llmgen', int(label), text)
for text in pd.read_csv(f'{FOLDER}/marketing.csv').sample(5000, random_state=1)['0']:
    put('marketing', 0, text)
for row in json.load(open(f'{FOLDER}/imnim.json')):
    put('imnim', 0, f"{row['subject']}\n\n{row['body']}")

for key, number in sorted(count.items()):
    print(*key, number)
