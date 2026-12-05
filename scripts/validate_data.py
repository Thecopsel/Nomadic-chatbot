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
    'хар' + r'\s*хорум', 'khark' + 'horum',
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
sources = {s['id'] for s in json.loads((data / 'nomadic-sources.json').read_text())}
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
