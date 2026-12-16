"""Build the shared BC Mapping artwork, palette and browser registry."""
import json
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'static/icons/categories'
INK = '#111426'

# Original glyphs in a 20-unit box. The field color also identifies the trail line.
TRAILS = {
    'hiking': ('Hiking', '#30f5b5', '''
        <circle cx="12" cy="3" r="2.4"/>
        <path d="M8 5l4 1 2 4 4-1v2l-5 2-2-3-1 2 4 3v4h-3v-3l-4-2-2 5H1l4-8 1-4zM3 4l3 1-2 6-3-1z"/>
        <path d="M17 8v11" stroke-width="1.6" stroke="currentColor"/>'''),
    'bike': ('Mountain biking', '#ff922f', '''
        <g stroke="currentColor" fill="none" stroke-width="2.2">
        <circle cx="4.6" cy="13.5" r="3.6"/><circle cx="15.4" cy="13.5" r="3.6"/>
        <path d="M4.6 13.5 8 7h6l-4 6.5H4.6zM7 5l3 8.5m5.4 0L13 3h3M5 5h4"/></g>'''),
    'ski': ('Resort skiing', '#58dfff', '''
        <circle cx="14" cy="3" r="2.35"/>
        <path d="M9 4l4 2 1 3 5-1v2l-6 2-2-3-2 1 4 2-3 4-3-1 2-2-5-2V9l4-3-4 1-2-2z"/>
        <path d="M1 13l15 4q2 .4 3-1" fill="none" stroke="currentColor" stroke-width="2.4"/>'''),
    'backcountry': ('Ski touring', '#c58aff', '''
        <path d="M1 16 8 3l3 6-2 3-1-3-4 7zM7 17l8-12h-4l2-3h6v6l-3 2V8l-6 10z"/>
        <path d="m13 17 3-5 3 5z"/>'''),
    'lift': ('Ski lift', '#ff5da9', '''
        <path d="M1 4 19 1v2L11 4.4V7h4l3 4v5l-3 3H5l-3-3v-5l3-4h4V5L1 6zM6 9l-2 4h5V9zm5 0v4h5l-2-4z" fill-rule="evenodd"/>'''),
    'trails': ('USFS trail', '#ffe04a', '''
        <path d="M8 1 1 10h3l-4 5h6v4h4v-4h5l-4-5h3zM15 4l-2 3 4 5h-2l2 3h-3v3h3v-3h3l-3-5h2z"/>'''),
    'tracks': ('Roads and tracks', '#b0becf', '''
        <path d="M2 2h6v3H2zm0 5h6v3H2zm0 5h6v3H2zm0 5h6v2H2zM12 1h6v2h-6zm0 4h6v3h-6zm0 5h6v3h-6zm0 5h6v3h-6z"/>'''),
    'roads': ('Forest road', '#fff1d5', '''
        <path fill-rule="evenodd" d="M7 2h6l6 16H1zM9.5 4l-.3 4h1.6l-.3-4zm-.6 7-.6 6h3.4l-.6-6z"/>'''),
    'mvum': ('Motor vehicle designation', '#ff6256', '''
        <path fill-rule="evenodd" d="M5 2h10l2 6h2v8h-1v3h-4v-3H6v3H2v-3H1V8h2zm2 2L6 8h8l-1-4zM3 10v3h3v-3zm11 0v3h3v-3z"/>'''),
    'blm': ('BLM route', '#739eff', '''
        <path d="M8 1h4v9h2V6h4v6l-2 2h-4v5H8v-7H4L2 10V4h4v4h2z"/>'''),
    'cpw': ('COTREX / CPW trail', '#bdff55', '''
        <path fill-rule="evenodd" d="M19 6a10 10 0 1 0 0 8l-5-2a4.5 4.5 0 1 1 0-4z"/>
        <circle cx="10" cy="10" r="2.5"/>'''),
}
PLACES = {
    'nuclear': ('Nuclear test archive', '#ffd082', '<path d="m10 0 2 7 6-4-3 6 5 2-6 2 1 6-5-4-5 4 1-6-6-2 5-2-3-6 6 4z" /><circle cx="10" cy="11" r="2" fill="#ffd082"/>'),
    'flightHistory': ('Flight test history', '#84daff', '<path d="M2 16Q7 -1 17 7L15 3l3-1 2 9-9 1 1-3 3-1Q9 4 5 17zM1 18h6v2H1z"/>'),
    'investigation': ('Public investigation', '#eea9ff', '<path d="M2 2h16v16H2zM5 5v2h10V5zm0 4v2h10V9zm0 4v2h6v-2z" fill-rule="evenodd"/>'),
    'shared': ('Shared destination', '#59f4df', '<circle cx="5" cy="6" r="3"/><circle cx="14" cy="5" r="4"/><path d="M0 16q0-7 7-6l-1 6zm8 1q0-8 6-7 6 0 6 7z"/>'),
    'dispersed': ('Dispersed camping area', '#ffdf62', '<path d="M1 17 7 7 5 4h3l1 1.5L10 4h3l-2 3 6 10h-6l-2-5-3 5zM16 1l-4 7h2l-1 2 2 3h2v-2h3l-2-3h2z"/>'),
    'waterfall': ('Waterfall', '#5bd2ff', """
        <path d="M1 3h8q6 0 6 6v6h-3V9q0-3-3-3H1zM1 8h6q3 0 3 3v4H7v-4H1zM17 7h2v6h-2z"/>
        <path d="M2 17q2-3 5 0 3 2 6 0 3-3 5 0" fill="none" stroke="currentColor" stroke-width="2.4"/>"""),
    'swimming': ('Swimming hole', '#68ffe4', """
        <circle cx="15.4" cy="7.5" r="3"/>
        <path d="m1 12 6-5-3-2 2-2 6 4-2 2 5 4H1z"/>
        <path d="M1 16q2-2 4 0t5 0 5 0 4 0" fill="none" stroke="currentColor" stroke-width="2.6"/>"""),
    'hotSpring': ('Hot spring', '#ff927c', """
        <path d="M6 2C1 6 8 6 5 10m6-9c-5 5 2 5-1 9m6-8c-5 4 2 4-1 8" stroke="currentColor" stroke-width="2.4" fill="none"/>
        <path d="M3 11q-3 5 7 5t7-5q3 1 3 3c0 7-20 7-20 0q0-2 3-3zM5 12h10v2H5z"/>"""),
    'backpacking': ('Camping', '#ffca75', '<path d="M1 17 8 5 6 2h3l1 1.5L11 2h3l-2 3 7 12h-6l-3-7-3 7z"/>'),
    'parking': ('Parking', '#84bdff', '<path fill-rule="evenodd" d="M5 2h6a6 6 0 0 1 0 12H9v5H5zm4 4v4h2a2 2 0 0 0 0-4z"/>'),
    'trailhead': ('Trailhead', '#67f3ed', '<path d="M8 1h4v2h4l3 3-3 3H1V3h7zm-4 9h14v5h-6v4H8v-4H4l-3-2.5z"/>'),
    'peak': ('Peak', '#f1f0ff', '<path fill-rule="evenodd" d="M0 17 9 2l4 7 2-3 5 11zM6 11l3-1 3 1-3-5z"/>'),
    'place': ('Place', '#ffdc64', '<path fill-rule="evenodd" d="M10 20S3 13 3 8a7 7 0 1 1 14 0c0 5-7 12-7 12zM7 8a3 3 0 1 0 6 0 3 3 0 1 0-6 0"/>'),
    'climb': ('Climbing', '#ff997d', '''
        <circle cx="11" cy="4" r="2.4"/>
        <path d="M3 4h1.8v12H3zm3 1 4 2 4-1 3-5 2 1-3 7-3 1 1 2 5 1-1 6h-3l1-4-4-1-4 5-2-2 4-6-1-2-3-1z"/>'''),
    'weather': ('Weather station', '#ffd854', '''
        <circle cx="7" cy="7" r="3.1"/><path d="M3 5 2 4m5-1V1m3 3 2-2M3 8H1" stroke="currentColor" stroke-width="2"/>
        <path d="M6 17a2.5 2.5 0 0 1 0-5h3a4 4 0 0 1 7.8 0 2.5 2.5 0 0 1-1 5z"/>'''),
    'snow': ('Snow depth', '#9eeeff', '''
        <path d="M10 1v18M2 5l16 10M2 15 18 5M7 2l3 3 3-3M7 18l3-3 3 3M2 9l4-2-1-4m13 8-4 2 1 4M2 11l4 2-1 4M18 9l-4-2 1-4" stroke="currentColor" stroke-width="2" fill="none"/>'''),
    'ownership': ('Land ownership', '#a4de8e', '<path d="M1 5l5-3v13l-5 3zm7-3 4 3v13l-4-3zm6 3 5-3v13l-5 3z"/>'),
    'surf': ('Surf spot', '#3ae6ff', '<path d="M0 15C6 15 4 2 14 3q5 1 5 6-3-5-7-1c-4 5 4 8 8 5-3 6-7 5-10 3l-3-1q-4 3-7 0z"/>'),
}


def symbol(role, size):
    label, color, art = (TRAILS if role in TRAILS else PLACES)[role]
    # Rounded tiles denote networks. Roundels denote individual places.
    if role in TRAILS:
        frame = (f'<rect width="24" height="24" rx="7" fill="#fff"/>'
                 f'<rect x="2" y="2" width="20" height="20" rx="5" stroke="{INK}" stroke-width="2" fill="{color}"/>')
    else:
        frame = (f'<circle cx="12" cy="12" r="12" fill="#fff"/>'
                 f'<circle cx="12" cy="12" r="10" stroke="{INK}" stroke-width="2" fill="{color}"/>')
    scale = 'translate(4 4) scale(.8)' if role in TRAILS else 'translate(4.5 4.5) scale(.75)'
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 24 24" style="display:block;stroke:none;shape-rendering:geometricPrecision">'
           f'<title>{label}</title>{frame}<g transform="{scale}" color="{INK}" fill="{INK}" '
           f'stroke-linecap="round" stroke-linejoin="round">{"".join(line.strip() for line in art.splitlines())}</g></svg>')
    ET.fromstring(svg)
    return svg


def build():
    manifest, symbols, styles = {}, {}, {}
    (OUT / 'native24').mkdir(exist_ok=True)
    for role, (label, color, _) in {**TRAILS, **PLACES}.items():
        styles[role] = dict(label=label, color=color)
        manifest[role] = dict(**styles[role], src=f'/icons/categories/{role}.svg',
                              map_src=f'/icons/categories/native24/{role}.svg', map_size=24)
        (OUT / f'{role}.svg').write_text(symbol(role, 44))
        symbols[role] = symbol(role, 24)
        (OUT / 'native24' / f'{role}.svg').write_text(symbols[role])
    (OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    js = '/* Generated by scripts/build_native_map_symbols.py */\n'
    for name, values in [('MapSymbolStyles', styles), ('NativeMapSymbols', symbols)]:
        js += f'const {name}=Object.freeze(' + json.dumps(values, indent=2) + ');\n'
    js += 'if(typeof module!=="undefined")module.exports=NativeMapSymbols;\n'
    (ROOT / 'static/map-symbols.js').write_text(js)
    print(f'Built {len(symbols)} map symbols.')


if __name__ == '__main__':
    build()
