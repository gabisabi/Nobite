"""
Step 3: learns the word table and writes extension/shared/wording_table.js.

    python3 -I tools/wording/train.py <folder> extension/shared/wording_table.js

Plain logistic regression (scikit-learn): every word or pair of neighbouring words gets one
weight, and a message's score is the start value plus the sum of its weights divided by the
square root of its number of different words. Only the "dev" part is used.
"""
import collections, json, sys
import numpy as np
import scipy.sparse as sparse
from sklearn.linear_model import LogisticRegression

FOLDER, TARGET = sys.argv[1:3]
SEEN_AT_LEAST, IN_COLLECTIONS, KEEP = 15, 3, 4000

# Left out on purpose. Who somebody is or where they come from is no sign of a scam: names,
# countries, nationalities, religions, and expressions typical of one country's English.
# Also dates, and words that only give away which collection a message came from.
LEFT_OUT = set('''kindly url utf http https www com net org html enron fwd nbsp phone number vince perl python debian linux
monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec mon tue wed thu fri sat sun
john james david michael robert mary mark paul peter george sarah maria anna emma chris mike steve tom jim bob bill joe dave jeff scott kevin brian eric daniel andrew smith johnson williams brown jones jane doe alex sam emily jessica lisa priya raj kumar singh ahmed ali mohammed muhammad hassan fatima wang li chen lee kim hr
nigeria nigerian ghana africa african ivory coast cote d'ivoire benin togo senegal kenya kenyan india indian pakistan pakistani china chinese russia russian iraq iran syria libya kuwait dubai uae malaysia malaysian singapore philippines philippine indonesia australia australian canada canadian america american usa uk british britain england london europe european france french germany german spain spanish italy italian mexico brazil japan japanese korea korean turkey israel egypt africa's south north west east zimbabwe congo liberia sierra leone burkina faso hong kong taiwan thailand vietnam ireland irish nz zealand lagos accra abidjan
jose monkey linus marcelo adedayo christian christ jesus god lord bless allah muslim islam islamic church bible pastor reverend hindu jewish sir madam barrister dr mr mrs ms miss sbi hdfc icici jio airtel yono rs inr myr sgd aed gbp ksh naira rupees lakh lakhs crore'''.split())

rows = [line.rstrip('\n').split('\t') for line in open(f'{FOLDER}/tokens.tsv')]
rows = [(source + '-+'[int(label)], int(label), int(words), found.split('|')) for part, source, label, words, found in rows if part == 'dev']
groups = np.array([row[0] for row in rows])
y = np.array([row[1] for row in rows])

seen, where = collections.Counter(), collections.defaultdict(set)
for group, _, _, found in rows:
    seen.update(found)
    for word in found:
        where[word].add(group)
names = sorted(word for word in seen if seen[word] >= SEEN_AT_LEAST and len(where[word]) >= IN_COLLECTIONS
               and not any(part in LEFT_OUT or part.rstrip("'s") in LEFT_OUT for part in word.split()))
column = {word: i for i, word in enumerate(names)}
starts, columns, values = [0], [], []
for _, _, words, found in rows:
    known = [column[word] for word in found if word in column]
    columns += known
    values += [1 / np.sqrt(words)] * len(known)
    starts.append(len(columns))
X = sparse.csr_matrix((np.array(values, np.float32), columns, starts), shape=(len(rows), len(names)))

# Large collections count as 2,500 messages at most; scams and honest messages count the same.
weight = np.zeros(len(y))
for group in set(groups):
    weight[groups == group] = min(1.0, 2500 / (groups == group).sum())
for label in (0, 1):
    weight[y == label] /= weight[y == label].sum()
weight *= 20000

# First find the words that matter, then weigh only those.
first = LogisticRegression(l1_ratio=1, C=5, solver='liblinear', max_iter=60, tol=1e-3, random_state=1).fit(X, y, sample_weight=weight).coef_[0]
matters = np.abs(first) * np.sqrt(np.asarray(X.multiply(X).sum(0)).ravel())
pick = [i for i in np.argsort(-matters)[:KEEP] if first[i]]
model = LogisticRegression(C=2, max_iter=300).fit(X[:, pick], y, sample_weight=weight)

table = collections.defaultdict(list)
for i, tenths in zip(pick, np.round(model.coef_[0] * 10).astype(int)):
    if tenths:
        table[int(tenths)].append(names[i])
lines = [f"    '{tenths}': {json.dumps('|'.join(sorted(table[tenths])))}," for tenths in sorted(table, reverse=True)]
open(TARGET, 'w').write('''/**
 * shared/wording_table.js — the word table for wording.js. Made by tools/wording/train.py, not by hand.
 * Weight (in tenths): the words and pairs of words that have it. Above zero is more common in scams.
 * Learned from the openly licensed collections named in docs/WORDING.md; it contains no messages.
 */
(() => {
  'use strict';
  const root = (globalThis.Nobite ??= {});
  root.wordingTable ??= { start: %s, weights: {
%s
  } };
})();
''' % (round(float(model.intercept_[0]), 2), '\n'.join(lines)))
print(sum(map(len, table.values())), 'words and pairs')
