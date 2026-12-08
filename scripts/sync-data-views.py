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
    old_by_id = {row['id']: row for row in original}
    updated = []
    for record in records:
        row = dict(old_by_id.get(record['id'], {field: '' for field in fields}))
        for field in fields:
            if field in record:
                value = record[field]
                if isinstance(value, list):
                    row[field] = ';'.join(value)
                elif isinstance(value, dict):
                    if field == 'source' and not row[field]:
                        row[field] = value.get('file', '') + '#' + value.get('topic', '')
                elif value is not None:
                    row[field] = str(value)
        updated.append(row)
    if original != updated:
        with target.open('w', encoding='utf-8-sig', newline='') as f:
            writer = csv.DictWriter(f, fieldnames=fields, lineterminator='\n')
            writer.writeheader()
            writer.writerows(updated)
