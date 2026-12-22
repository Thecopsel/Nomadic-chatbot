"""Validate exported formats and prevent old business identity from reappearing."""
import csv
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
data = root / 'data'
records = json.loads((data / 'general-knowledge.json').read_text())['records']
manifest = json.loads((data / 'manifest.json').read_text())
assert len(records) == manifest['records']
assert len({r['id'] for r in records}) == len(records)
assert all(r['title'] and r['answer'] and r['aliases'] for r in records)
assert all(r['shortAnswer'] and r['detailedAnswer'] for r in records if r['scope'] == 'general_clothing_guidance')
lines = [json.loads(line) for line in (data / 'general-knowledge.jsonl').read_text().splitlines()]
assert lines == records
with (data / 'general-knowledge.csv').open(encoding='utf-8-sig', newline='') as f:
    rows = list(csv.DictReader(f))
assert len(rows) == len(records)
assert [r['answer'] for r in rows] == [r['answer'] for r in records]
# Identity fragments are split so the validation code itself contains no old identity.
forbidden = re.compile('|'.join([
    'chi' + r'm(?:e?g|gee)', 'чим' + 'гээ', '9912' + r'\s*9016',
    '100085' + '347003318', '100228' + '752830527',
]), re.I)
for file in data.iterdir():
    assert not forbidden.search(file.read_text(encoding='utf-8-sig')), file.name
    if file.suffix == '.json':
        json.loads(file.read_text())
store = json.loads((data / 'store.json').read_text())
assert store['products'] == [] and store['generalKnowledgeEnabled'] is False
assert store['provenance']['postsFullyReviewed'] is False
assert store['provenance']['commentsReviewed'] is False
footwear = json.loads((data / 'felt-footwear-knowledge.json').read_text())['records']
assert json.loads((data / 'nomadic-faq.json').read_text()) == footwear
assert len(footwear) == manifest['feltFootwear']['records']
source_rows = json.loads((data / 'nomadic-sources.json').read_text())
sources = {s['id'] for s in source_rows}
# The current Page cover independently shows this location; it is not an old-business identity.
for r in footwear:
    if re.search('хар' + r'\s*хорум', r['answer'], re.I):
        assert {'page-cover-2026-12-08', 'user-address-2026-12-22'} & set(r['sourceIds'])
assert any(s['id'] == 'page-cover-2026-12-08' and s['observedAt'] == '2026-12-08' for s in source_rows)
assert len({r['id'] for r in footwear}) == len(footwear)
assert all(set(r['sourceIds']) <= sources for r in footwear)
assert all(not r['isActualCustomerComment'] for r in footwear)
assert [json.loads(line) for line in (data / 'felt-footwear-knowledge.jsonl').read_text().splitlines()] == footwear
with (data / 'felt-footwear-knowledge.csv').open(encoding='utf-8-sig', newline='') as f:
    footwear_csv = list(csv.DictReader(f))
assert [r['answer'] for r in footwear_csv] == [r['answer'] for r in footwear]
products = json.loads((data / 'nomadic-products.json').read_text())
assert all(p['price'] is None and p['stock'] is None and p['sizes'] is None for p in products)
assert all(set(p['sourceIds']) <= sources for p in products)
print(f'OK: {len(footwear)} footwear records and {len(products)} visual product groups; sources resolve.')
print(f'OK: {len(records)} records, JSON/JSONL/CSV agree; previous business identity absent.')

search_aliases = json.loads((data / "search-aliases.json").read_text())
footwear_ids = {r["id"] for r in footwear}
assert set(search_aliases) <= footwear_ids
assert all(isinstance(v, list) and all(isinstance(x, str) and x.strip() for x in v) for v in search_aliases.values())
evaluation = json.loads((data / "understanding-evaluation.json").read_text())["cases"]
assert all(c["expected"] is None or c["expected"] in footwear_ids for c in evaluation)
print(f"OK: search aliases reference existing FAQ; {len(evaluation)} independent wording cases.")

# Expansion must remain unique, concise and traceable, without manufactured stock or reviews.
assert len({re.sub(r'\W', '', r['question'].lower()) for r in footwear}) == len(footwear)
assert all(0 < len(r['answer']) <= 650 for r in footwear)
for r in footwear[144:400]:
    if r['status'] == 'user_provided':
        assert {'user-catalog-2026-12-14', 'user-address-2026-12-22', 'user-policy-2026-12-22'} & set(r['sourceIds'])
        continue
    assert r['sourceIds'] == ['advisory']
    assert r['status'] in ('general_guidance', 'needs_confirmation')
    assert r['requiresStaffConfirmation'] == (r['status'] == 'needs_confirmation')
corpus = json.loads((data / 'question-variants.json').read_text())
assert corpus['actualCustomerMessages'] == 0
assert all(r['faqId'] in footwear_ids for r in corpus['records'])
training = {v['text'] for r in corpus['records'] for v in r['variants']}
assert all(c['expected'] in footwear_ids and c['query'] not in training for c in corpus['evaluationCases'])
coverage = json.loads((data / 'catalog-coverage.json').read_text())
assert len(coverage['topics']) == 10 and not coverage['actualCustomerDataIncluded']
assert all(set(t['faqIds']) <= footwear_ids for t in coverage['topics'])
print(f"OK: unique concise FAQ, {len(training)} authored variants, {len(corpus['evaluationCases'])} held-out cases; coverage references resolve.")

confirmed = json.loads((data / 'confirmed-catalog.json').read_text())
assert len(confirmed['models']) == manifest['feltFootwear']['confirmedModels'] == 4
for m in confirmed['models']:
    assert m['stock'] is None and m['basePrice'] > 0 and m['sizeMin'] <= m['sizeMax']
    assert set(m['sourceIds']) <= sources
    assert {m['priceFaqId'], m['sizeFaqId'], m['detailFaqId']} <= footwear_ids
assert confirmed['ordering']['advancePercent'] == 100
assert confirmed['ordering']['leadTimeDays'] == [3, 7]
assert confirmed['ordering']['loanAppsAvailable'] is False
assert confirmed['ordering']['bankAccount'] is None
print('OK: four user-confirmed model prices/ranges; unknown stock and bank preserved.')

wordings = json.loads((data / 'catalog-question-variants.json').read_text())
assert wordings['provenance'] == 'authored_examples_not_customer_chat_import'
assert set(wordings['sourceIds']) <= sources
training = {q for r in wordings['records'] for q in r['variants']}
assert all(r['faqId'] in footwear_ids for r in wordings['records'])
assert all(c['expected'] in footwear_ids and c['query'] not in training for c in wordings['evaluationCases'])
print(f"OK: confirmed catalog has {len(training)} authored wording variants and {len(wordings['evaluationCases'])} held-out cases.")
