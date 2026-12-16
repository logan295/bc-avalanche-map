"""Regenerate historical map references. Requires PyMuPDF for this offline build only."""
import datetime
import json
import re
import sys
import urllib.request
from pathlib import Path

import fitz

DOE = 'https://www.govinfo.gov/content/pkg/GOVPUB-E11-PURL-gpo82304/pdf/GOVPUB-E11-PURL-gpo82304.pdf'
OUT = Path(__file__).resolve().parents[1] / 'static/data/history.geojson'


def tests(document):
    # The fixed edition has a second, alphabetical table with one row per
    # detonation. Retain its reference and date, omit technical specifications.
    for index in range(87, 117):
        words = document[index].get_text('words')
        for x, y, _, _, stamp, *_ in words:
            if not re.fullmatch(r'\d\d/\d\d/\d{4}', stamp):
                continue
            row = sorted((round(a), text) for a, b, _, _, text, *_ in words if abs(b-y) < 3)
            def column(lo, hi):
                return ' '.join(w for left,w in row if lo <= left < hi)
            name = re.sub(r'[^ -~]', '', column(105, 250)).strip()
            # Missing coordinates, non-nuclear experiments and zero yields
            # should never show up as confirmed nuclear explosions.
            if not name or 'zero' in column(1010, 1110).lower():
                continue
            try:
                lat, lon = float(column(674, 730)), float(column(730, 797))
            except ValueError:
                continue
            if not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat,lon)==(0,0):
                raise ValueError(stamp)
            date = datetime.datetime.strptime(stamp, '%m/%d/%Y').date().isoformat()
            yield record('nuclear', name, [round(lon, 2),round(lat, 2)], date,
                         'U.S. Department of Energy', DOE+'#page='+str(index+1),
                         'U.S. historical test archive · Approximate location · Date in GMT')


def record(category, name, coord, date, source, url, description):
    return dict(type='Feature', geometry=dict(type='Point',coordinates=coord),
                properties=dict(category=category,name=name,date=date,source=source,
                                source_url=url,description=description))


def build(data):
    with fitz.open(stream=data, filetype='pdf') as doc:
        records = list(tests(doc))
    if len(records) < 1000 or not any(r['properties']['name']=='Trinity' for r in records):
        raise ValueError('Unexpected DOE edition. Review the alphabetical table before updating.')
    records.extend([
        record('flightHistory','White Sands · Early flight tests',[-106.5,32.5],'1946-04',
               'National Park Service','https://www.nps.gov/articles/white-sands-v2-launching-site.htm',
               'White Sands, New Mexico. The National Park Service documents the first launch in this historic test series in April 1946. Regional reference.'),
        record('flightHistory','Cape Canaveral · First launch',[-80.6,28.5],'1950-07-24',
               'NASA','https://www.nasa.gov/history/75-years-ago-first-launch-of-a-two-stage-rocket/',
               'The first rocket flight from Cape Canaveral took place on July 24, 1950. Regional reference.'),
        record('investigation','Zorro Ranch · Santa Fe County',[-106,35.5],'2026-02-19',
               'New Mexico Department of Justice','https://nmdoj.gov/press-release/statement-from-the-new-mexico-department-of-justice-regarding-zorro-ranch/',
               'Jeffrey Epstein investigation. New Mexico announced it would reopen its investigation into alleged illegal activity. This record documents the announcement. Allegations remain unproven. County reference only.')
    ])
    for i,feature in enumerate(records):
        feature['properties']['id']='archive-'+str(i)
    OUT.write_text(json.dumps(dict(type='FeatureCollection',features=records),separators=(',',':')))
    print(len(records),'historical references')


if __name__=='__main__':
    build(Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(DOE,timeout=60).read())
