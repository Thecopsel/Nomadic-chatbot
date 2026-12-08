"""Synchronize customer text in CSV/JSONL views without changing machine metadata."""
import csv
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1] / 'data'
for stem in ['felt-footwear-knowledge', 'general-knowledge']:
    records = json.loads((root / (stem + '.json')).read_text())['records']
    target = root / (stem + '.jsonl')
    old = [json.loads(line) for line in target.read_text().splitlines() if line.strip()]
    if old != records:
        target.write_text(''.join(json.dumps(record, ensure_ascii=False) + '\n' for record in records))
    target = root / (stem + '.csv')
    with target.open(encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f)
        fields, original = reader.fieldnames, list(reader)
    by_id = {record['id']: record for record in records}
    updated = []
    for old_row in original:
        row, record = dict(old_row), by_id[old_row['id']]
        for field in ['question', 'answer', 'shortAnswer', 'detailedAnswer', 'title']:
            if field in row and field in record:
                row[field] = record[field]
        updated.append(row)
    if original != updated:
        with target.open('w', encoding='utf-8-sig', newline='') as f:
            writer = csv.DictWriter(f, fieldnames=fields, lineterminator='\n')
            writer.writeheader()
            writer.writerows(updated)
