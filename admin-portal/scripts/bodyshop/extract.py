"""Turns the "Bodyshop Master Equipment List" workbook into a review sheet
and a photo folder for import.mjs.

    python -I admin-portal/scripts/bodyshop/extract.py "<workbook.xlsx>" ["<output folder>"]

The default output folder is ~/Downloads/Bodyshop import. It gets:

  review.xlsx   one row per line of equipment, with its photo, the proposed
                name, department, category, location and fields. Edit it in
                Excel (Include, Track as, any value); import.mjs reads it back.
  photos/       site/photo-<n>.jpg   the site photos, by their Photo No.
                rows/<ref>-<k>.jpg   pictures placed in a row but not among
                                     the site photos
                catalogue/<ref>.jpg  the catalogue pictures (Tools & VAS)

Needs openpyxl and Pillow. Reads the workbook only; never writes to it.
"""

import datetime
import hashlib
import io
import re
import sys
from pathlib import Path

import openpyxl
from openpyxl.drawing.image import Image as XLImage
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from PIL import Image

MAX_PHOTO_PX = 1600
THUMB_PX = 84

BODY_SHOP = 'Body Shop'
WORKSHOP = 'Audi Workshop'
RECEPTION = 'Audi Direct Reception'

DEPARTMENTS = [BODY_SHOP, WORKSHOP]
LOCATIONS = [BODY_SHOP, WORKSHOP, RECEPTION]
CATEGORIES = [
    'Lifts',
    'Workshop machines',
    'Paint & preparation',
    'Body repair & straightening',
    'Welding & cutting',
    'VAS special tools',
    'Hand & power tools',
    'Workshop furniture',
    'Safety equipment',
]
EACH, ONE = 'Each unit', 'One asset'

# Proposals per line, keyed by the line's No. in its sheet. The original
# description is checked: if the workbook's line differs, the proposal is
# not used and the line is flagged.
#   (description in the workbook, proposed name, category, track as)
BODY_SHOP_LINES = {
    1: ('Work Bench', 'Work Bench', 'Workshop furniture', EACH),
    2: ('Alumina Welding Machine', 'Aluminium Welding Machine', 'Welding & cutting', EACH),
    3: ('Spray Paint Booth', 'Spray Paint Booth', 'Paint & preparation', EACH),
    4: ('Mutibody Master Standard 5x7 (Aluminum) S-tec Germany', 'Multibody Master Standard 5x7 (Aluminium), S-tec Germany', 'Body repair & straightening', EACH),
    5: ('MultiSpeedMaster - Starter (Paint Dryer & Sanding)', 'MultiSpeed Master Starter (Paint Dryer & Sanding)', 'Paint & preparation', EACH),
    6: ('MultiSpeed Master - Eco (Preparation)', 'MultiSpeed Master Eco (Preparation)', 'Paint & preparation', EACH),
    7: ('Standard Bay Framework', 'Standard Bay Framework', 'Paint & preparation', EACH),
    8: ('Multispeed Master - Standard Smart Repair Bay + Spraygun for Smart Repair', 'MultiSpeed Master Standard Smart Repair Bay with Spray Gun', 'Paint & preparation', EACH),
    9: ('Angle Grinder', 'Angle Grinder', 'Hand & power tools', EACH),
    10: ('10 Tons Collission Kit', '10 Ton Collision Kit', 'Body repair & straightening', EACH),
    11: ('Body Repair Set - Master Kit', 'Body Repair Set, Master Kit', 'Body repair & straightening', EACH),
    12: ('Celette Sevene Bench Set', 'Celette Sevne Bench Set', 'Body repair & straightening', EACH),
    13: ('Celette Pulling Set', 'Celette Pulling Set', 'Body repair & straightening', EACH),
    14: ('Pulling Flange', 'Pulling Flange', 'Body repair & straightening', EACH),
    15: ('Cellette Pulley - Block', 'Celette Pulley Block', 'Body repair & straightening', EACH),
    16: ('SATA Combi Fine Filter', 'SATA Combi Fine Filter', 'Paint & preparation', ONE),
    17: ('Drill', 'Drill', 'Hand & power tools', EACH),
    18: ('SATA Filter Pressure Reducer', 'SATA Filter Pressure Reducer', 'Paint & preparation', ONE),
    19: ('Hand Helf Infrared Dryer', 'Hand-held Infrared Dryer', 'Paint & preparation', EACH),
    20: ('Heat Gun', 'Heat Gun', 'Hand & power tools', EACH),
    21: ('Hose for Spray Booth', 'Spray Booth Hose', 'Paint & preparation', ONE),
    22: ('SATA Jet 1000HRP', 'SATA Jet 1000 H RP Spray Gun', 'Paint & preparation', EACH),
    23: ('SATA Jet 3000BHVLB', 'SATA Jet 3000 B HVLP Spray Gun', 'Paint & preparation', EACH),
    24: ('TB Mobile Short-Wave Infra-Red Dryer', 'TB Mobile Short-Wave Infrared Dryer', 'Paint & preparation', EACH),
    25: ('Infra Red Dryer Medium', 'Infrared Dryer, Medium', 'Paint & preparation', EACH),
    26: ('Trolley Toolbox', 'Trolley Toolbox', 'Workshop furniture', EACH),
    27: ('Vacuum, Dry Sanding', 'Dry Sanding Vacuum', 'Paint & preparation', EACH),
    28: ('PTG/UNISPOT-90', 'PTG/UNISPOT-90', 'Body repair & straightening', EACH),
    29: ('Spray Gun for Smart Repair', 'Spray Gun for Smart Repair', 'Paint & preparation', EACH),
    30: ('Paint Mixture Room', 'Paint Mixing Room', 'Paint & preparation', EACH),
    31: ('Power Plasma 2025', 'Power Plasma 2025', 'Welding & cutting', EACH),
    32: ('Polish Machine Bigfoot Standard Kit', 'Polishing Machine, Bigfoot Standard Kit', 'Hand & power tools', EACH),
    33: ('SATA Respirator Kit', 'SATA Respirator Kit', 'Safety equipment', EACH),
    34: ('SATA Clean RCS-The Turbo Cleaner', 'SATA Clean RCS Turbo Cleaner', 'Paint & preparation', EACH),
}

VAS = 'VAS special tools'
TOOLS_LINES = {
    1: ('Paint Room', 'Paint Room', 'Paint & preparation', EACH),
    2: ('Panel Stand', 'Panel Stand', 'Workshop furniture', EACH),
    3: ('Panel Stand x', 'Panel Stand X', 'Workshop furniture', EACH),
    4: ('Hydraulic Straighter', 'Hydraulic Straightener', 'Body repair & straightening', EACH),
    5: ('Composition', 'Composition', 'Body repair & straightening', EACH),
    6: ('Set Piston', 'Piston Set', 'Body repair & straightening', EACH),
    7: ('HOOK CLAMPS and CROSS MEMBER', 'Hook Clamps and Cross Member', 'Body repair & straightening', EACH),
    8: ('PULL  HANDLE', 'Pull Handle', VAS, EACH),
    9: ('Doors Stand', 'Door Stand', VAS, EACH),
    10: ('Suction Lifter', 'Suction Lifter', VAS, EACH),
    11: ('Door Tensioner', 'Door Tensioner', VAS, EACH),
    12: ('RemovalKit', 'Removal Kit', VAS, EACH),
    13: ('Plastic Strip', 'Plastic Strip', VAS, EACH),
    14: ('Safety Cable', 'Safety Cable', VAS, EACH),
    15: ('Pneumatic Hamm', 'Pneumatic Hammer', VAS, EACH),
    16: ('Hand Gun', 'Hand Gun', VAS, EACH),
    17: ('Dent Removal', 'Dent Removal', VAS, EACH),
    18: ('Wind Removal', 'Windscreen Removal', VAS, EACH),
    19: ('Wind STand', 'Windscreen Stand', VAS, EACH),
    20: ('Telescopic Gauge', 'Telescopic Gauge', VAS, EACH),
    21: ('Double Hook', 'Double Hook', VAS, EACH),
    22: ('Suspension Strut', 'Suspension Strut', VAS, EACH),
    23: ('Cutting Body', 'Cutting Body', VAS, EACH),
    24: ('Suspendion Stut', 'Suspension Strut', VAS, EACH),
    25: ('Wire reel', 'Wire Reel', VAS, EACH),
    26: ('Riveter Supp', 'Riveter Supp', VAS, EACH),
    27: ('Belt Sender', 'Belt Sander', 'Hand & power tools', EACH),
    28: ('Roller Hook', 'Roller Hook', VAS, EACH),
    29: ('Spottle Drill', 'Spot Weld Drill', VAS, EACH),
    30: ('Drill 3/8 Key', 'Drill 3/8 Key', 'Hand & power tools', EACH),
    31: ('Finishing File', 'Finishing File', 'Hand & power tools', ONE),
    32: ('Air Rivet Gun', 'Air Rivet Gun', 'Hand & power tools', EACH),
    33: ('Air Rivet Manual', 'Air Rivet Manual', 'Hand & power tools', EACH),
    34: ('Riverter Rechargeable', 'Rechargeable Riveter', VAS, EACH),
    35: ('Gas Wilding Set', 'Gas Welding Set', 'Welding & cutting', EACH),
    36: ('Nut Pressure Gun', 'Nut Pressure Gun', 'Hand & power tools', EACH),
    37: ('Blow Gun', 'Blow Gun', 'Hand & power tools', ONE),
    38: ('Masks', 'Masks', 'Safety equipment', ONE),
    39: ('cartridge heater', 'Cartridge Heater', VAS, EACH),
    40: ('spray gun for primer', 'Primer Spray Gun', 'Paint & preparation', EACH),
}

# Lines that are the same thing as a line on another sheet: left out by
# default (Include = N), with the reason.
SAME_AS = {
    ('TLS', 1): 'Same room as Body Shop Equipment #30 (Paint Mixture Room)',
}

# Names unclear enough that someone should confirm them.
UNCLEAR = {('TLS', 5), ('TLS', 23), ('TLS', 26), ('TLS', 33), ('BSE', 28)}

LIFT_TYPES = {
    'electrohydraulic 4 post lift': 'Electro-hydraulic 4-post lift',
    'electromechanical 2 post lift': 'Electromechanical 2-post lift',
    'electro hydraulic 2 post lift': 'Electro-hydraulic 2-post lift',
    'four post lift wheel alignment version': '4-post lift, wheel alignment version',
    'double scissor lift (audi direct reception )': 'Double scissor lift',
    'double scissor lift (audi direct reception)': 'Double scissor lift',
    'wheel balancer': 'Wheel balancer',
    'tyre changer': 'Tyre changer',
    'wheel alignment machine': 'Wheel alignment machine',
    'drive-on platform lift (dismantling bay)': 'Drive-on platform lift (dismantling bay)',
}
MACHINES = {'Wheel balancer', 'Tyre changer', 'Wheel alignment machine'}
BRANDS = {'nexion spa': 'Nexion'}
SOURCES = {'local': 'Local purchase', 'nehme': 'Nehme'}

COLUMNS = [
    # (header, width)
    ('Photo', 14),
    ('Include', 8),
    ('Ref', 9),
    ('Source', 26),
    ('Name', 34),
    ('Name in workbook', 30),
    ('Qty', 6),
    ('Track as', 11),
    ('Assets', 8),
    ('Asset ID', 18),
    ('Department', 16),
    ('Category', 24),
    ('Location', 20),
    ('Supplier / brand', 16),
    ('Model', 20),
    ('Model year', 10),
    ('Serial no.', 14),
    ('Tool no.', 14),
    ('Unit price (QAR)', 12),
    ('Description', 44),
    ('Photo file', 26),
    ('Flags', 50),
]
COL = {name: i + 1 for i, (name, _) in enumerate(COLUMNS)}


def norm(text):
    return re.sub(r'\s+', ' ', str(text or '')).strip()


def key(text):
    return norm(text).lower()


def number(value):
    if value is None or value == '':
        return None
    if isinstance(value, (int, float)):
        return value
    text = norm(value).replace(',', '')
    try:
        return float(text)
    except ValueError:
        return None


def int_text(value):
    """12345.0 -> '12345'; other values as trimmed text."""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return norm(value)


def photo_numbers(value):
    """The photo numbers in a Photo No. cell, and whether Excel had made it a date."""
    if value is None:
        return [], False
    if isinstance(value, datetime.datetime):
        # Excel read "12, 13" as 13 December; the month and day are the numbers.
        return [value.month, value.day], True
    if isinstance(value, (int, float)):
        return [int(value)], False
    return [int(n) for n in re.findall(r'\d+', str(value))], False


def header_map(ws):
    """The header row's columns by lower-case name, and the first data row.

    The header is the first row (of the first ten) with a "Description" cell.
    """
    for row in ws.iter_rows(min_row=1, max_row=10):
        names = {key(c.value).rstrip('/').strip(): c.column for c in row if c.value is not None}
        if 'description' in names:
            return names, row[0].row + 1
    raise SystemExit(f'No header row with "Description" in sheet {ws.title!r}')


def column(headers, *names):
    for name in names:
        if name in headers:
            return headers[name]
    raise SystemExit(f'Column not found: {names[0]!r} (headers: {sorted(headers)})')


def images_by_row(ws):
    """{excel row: [(column, bytes)]} for the pictures placed in the sheet."""
    rows = {}
    for img in ws._images:
        start = getattr(img.anchor, '_from', None)
        if start is None:
            continue
        rows.setdefault(start.row + 1, []).append((start.col + 1, img._data()))
    for pictures in rows.values():
        pictures.sort(key=lambda p: p[0])
    return rows


def digest(data):
    return hashlib.sha1(data).hexdigest()


def save_jpeg(data, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(io.BytesIO(data)) as im:
        im = im.convert('RGB')
        im.thumbnail((MAX_PHOTO_PX, MAX_PHOTO_PX), Image.LANCZOS)
        im.save(path, 'JPEG', quality=88, optimize=True)


def thumbnail(path):
    with Image.open(path) as im:
        im = im.convert('RGB')
        im.thumbnail((THUMB_PX * 2, THUMB_PX * 2), Image.LANCZOS)
        out = io.BytesIO()
        im.save(out, 'JPEG', quality=85)
    out.seek(0)
    pic = XLImage(out)
    scale = THUMB_PX / max(pic.width, pic.height)
    pic.width, pic.height = round(pic.width * scale), round(pic.height * scale)
    return pic


class Line:
    def __init__(self, ref, source, sheet_row):
        self.ref = ref
        self.source = source
        self.sheet_row = sheet_row
        self.include = 'Y'
        self.name = ''
        self.original = ''
        self.qty = 1
        self.track = EACH
        self.asset_id = ''
        self.department = BODY_SHOP
        self.category = ''
        self.location = BODY_SHOP
        self.supplier = ''
        self.model = ''
        self.model_year = ''
        self.serial = ''
        self.tool_no = ''
        self.unit_price = None
        self.details = []
        self.photos = []  # numbers of site photos
        self.extra_pictures = []  # (bytes) placed in the row, not site photos
        self.catalogue = None  # bytes
        self.photo_file = ''
        self.flags = []


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    source = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else Path.home() / 'Downloads' / 'Bodyshop import'
    out.mkdir(parents=True, exist_ok=True)

    wb = openpyxl.load_workbook(source, data_only=True)
    checks = []

    # ── site photos ─────────────────────────────────────────────────────────
    site = wb['Site Photos']
    site_pictures = images_by_row(site)
    site_by_number, site_by_digest, site_claims = {}, {}, {}
    for row in site.iter_rows(min_row=3):
        n = row[0].value
        if not isinstance(n, (int, float)):
            continue
        n = int(n)
        pictures = site_pictures.get(row[0].row, [])
        if not pictures:
            checks.append(f'Site photo {n} ({row[1].value}) has no picture in the sheet')
            continue
        data = pictures[0][1]
        path = out / 'photos' / 'site' / f'photo-{n}.jpg'
        save_jpeg(data, path)
        site_by_number[n] = path
        site_by_digest.setdefault(digest(data), n)
        site_claims[n] = (norm(row[3].value), norm(row[5].value))
    checks.append(f'Site photos saved: {len(site_by_number)}')

    lines = []

    # ── Body Shop Equipment ─────────────────────────────────────────────────
    ws = wb['Body Shop Equipment']
    h, first = header_map(ws)
    c_no, c_desc, c_qty, c_price = column(h, 'no'), column(h, 'description'), column(h, 'qty'), column(h, 'unit price')
    c_photo = column(h, 'photo no.')
    pictures = images_by_row(ws)
    for r in range(first, ws.max_row + 1):
        no, desc = ws.cell(r, c_no).value, norm(ws.cell(r, c_desc).value)
        if not desc:
            continue
        if not isinstance(no, (int, float)):
            checks.append(f'Body Shop Equipment row {r} skipped (no line number): {desc}')
            continue
        no = int(no)
        line = Line(f'BSE-{no:02d}', f'Body Shop Equipment #{no}', r)
        line.original = desc
        line.qty = int(number(ws.cell(r, c_qty).value) or 1)
        line.unit_price = number(ws.cell(r, c_price).value)
        apply_proposal(line, BODY_SHOP_LINES.get(no), desc)
        attach_photos(line, ws.cell(r, c_photo).value, pictures.get(r, []), site_by_digest, min_col=c_photo + 1)
        lines.append(line)

    # ── Q-Auto Tools & VAS ──────────────────────────────────────────────────
    ws = wb['Q-Auto Tools & VAS']
    h, first = header_map(ws)
    c_no, c_desc = column(h, 'no'), column(h, 'description')
    c_tool, c_vas, c_qty = column(h, 'vag special tool'), column(h, 'vas tool'), column(h, 'qty')
    c_cat, c_photo = column(h, 'catalogue image'), column(h, 'photo no.')
    pictures = images_by_row(ws)
    for r in range(first, ws.max_row + 1):
        no, desc = ws.cell(r, c_no).value, norm(ws.cell(r, c_desc).value)
        if not desc:
            continue
        if not isinstance(no, (int, float)):
            checks.append(f'Tools & VAS row {r} skipped (no line number): {desc}')
            continue
        no = int(no)
        line = Line(f'TLS-{no:02d}', f'Q-Auto Tools & VAS #{no}', r)
        line.original = desc
        line.qty = int(number(ws.cell(r, c_qty).value) or 1)
        tool = norm(ws.cell(r, c_tool).value)
        if key(tool) in SOURCES:
            line.supplier = SOURCES[key(tool)]
        elif tool:
            fixed = re.sub(r'^VS/', 'VAS/', tool)
            line.tool_no = fixed
            line.details.append(f'Tool no. {fixed}')
            if fixed != tool:
                line.flags.append(f'Tool no. corrected from {tool}')
        apply_proposal(line, TOOLS_LINES.get(no), desc)
        row_pictures = pictures.get(r, [])
        catalogue = [p for p in row_pictures if p[0] == c_cat]
        if catalogue:
            line.catalogue = catalogue[0][1]
        attach_photos(line, ws.cell(r, c_photo).value, row_pictures, site_by_digest, min_col=c_photo + 1)
        lines.append(line)

    # ── Lifts & Machines ────────────────────────────────────────────────────
    ws = wb['Lifts & Machines']
    h, first = header_map(ws)
    c_sno, c_seq, c_desc = column(h, 's no.'), column(h, 'seq. no'), column(h, 'description')
    c_brand, c_model, c_serial = column(h, 'brand'), column(h, 'model/year'), column(h, 'serial no')
    c_cap, c_bay, c_lift = column(h, 'capacity'), column(h, 'location / bay no.'), column(h, 'lift no')
    c_power, c_remark, c_tag = column(h, 'power incomer'), column(h, 'remark'), column(h, 'assets tag no')
    c_maint, c_photo = column(h, 'maintenance remarks'), column(h, 'photo no.')
    pictures = images_by_row(ws)
    body_shop_section = False
    for r in range(first, ws.max_row + 1):
        sno, desc = ws.cell(r, c_sno).value, norm(ws.cell(r, c_desc).value)
        if key(sno) == 'body shop lifts' and not desc:
            body_shop_section = True
            continue
        if not desc:
            continue
        sno_text = int_text(sno)
        line = Line(f'LFT-{sno_text.zfill(2) if sno_text.isdigit() else sno_text}', f'Lifts & Machines #{sno_text}', r)
        line.original = desc
        base = LIFT_TYPES.get(key(desc).replace('  ', ' '), desc)
        seq = norm(ws.cell(r, c_seq).value)
        bay = norm(ws.cell(r, c_bay).value)
        lift_no = norm(ws.cell(r, c_lift).value)
        remark = norm(ws.cell(r, c_remark).value)
        lift_n = re.findall(r'\d+', lift_no)
        if body_shop_section:
            line.name = f'Body shop lift {sno_text} – {base}'
            line.department = line.location = BODY_SHOP
        else:
            line.department = WORKSHOP
            line.location = RECEPTION if bay.upper().startswith('DR') else WORKSHOP
            if lift_n:
                line.name = f'Lift {lift_n[0]} – {base}'
            elif base in MACHINES:
                line.name = base
            elif bay.upper().startswith('DR'):
                line.name = f'{base} {bay.replace(" ", "")}'
            elif remark:
                line.name = f'{remark} – {base}'
            else:
                line.name = base
        line.category = 'Workshop machines' if base in MACHINES else 'Lifts'
        brand = norm(ws.cell(r, c_brand).value)
        line.supplier = BRANDS.get(key(brand), brand)
        model = norm(ws.cell(r, c_model).value)
        m = re.match(r'^(.*?)\s*/\s*((?:19|20)\d\d)$', model)
        line.model, line.model_year = (norm(m.group(1)), m.group(2)) if m else (model, '')
        serial = int_text(ws.cell(r, c_serial).value)
        if re.match(r'^AU\d{4}', serial):
            line.details.append(f'Register no. {serial.split(" ")[0]}' + (' (serial not available)' if 'NA' in serial else ''))
            line.flags.append(f'Serial column holds "{serial}", kept as a register number')
        else:
            line.serial = serial
        tag = norm(ws.cell(r, c_tag).value)
        if tag:
            line.asset_id = tag
        capacity = norm(ws.cell(r, c_cap).value)
        cap = re.match(r'^(\d+)\s*kg$', capacity, re.I)
        if cap:
            line.details.append(f'{int(cap.group(1)):,} kg')
        elif capacity:
            line.details.append(capacity)
        if bay and bay != BODY_SHOP:
            line.details.append(f'Bay {bay}')
        if lift_no:
            line.details.append(lift_no[0].upper() + lift_no[1:])
        power = norm(ws.cell(r, c_power).value)
        if power:
            line.details.append(f'Power {power}')
        if remark and remark not in line.name and remark != bay:
            line.details.append(remark)
        maint = norm(ws.cell(r, c_maint).value)
        if maint:
            line.details.append(f'Maintenance: {maint}')
        if seq:
            line.details.append(f'Seq. no. {seq}')
        attach_photos(line, ws.cell(r, c_photo).value, pictures.get(r, []), site_by_digest, min_col=c_photo + 1)
        lines.append(line)

    # ── photos, duplicates, checks ──────────────────────────────────────────
    users = {}
    for line in lines:
        for n in line.photos:
            users.setdefault(n, []).append(line)
            if n not in site_by_number:
                line.flags.append(f'Photo {n} is not among the site photos')
    for line in lines:
        shared = []
        for n in line.photos:
            others = [o for o in users[n] if o is not line]
            if others:
                shared.append(f'photo {n} with ' + ', '.join(f'{o.source} ({o.original})' for o in others))
        if shared:
            line.flags.append('Shares ' + '; '.join(shared))
        reason = SAME_AS.get((line.ref[:3], int(re.sub(r'\D', '', line.ref) or 0)))
        if reason:
            line.include = 'N'
            line.flags.insert(0, reason + ' – left out')

    for line in lines:
        choose_photo(line, site_by_number, out)

    unused = [n for n in site_claims if n not in users]
    if unused:
        checks.append(
            'Site photos not linked to any line (left out): '
            + ', '.join(str(n) for n in unused)
            + '. In this workbook they are general shots: a box label, a tool case, the special-tool shelving and a lift column.'
        )

    for sheet, expected in summary_counts(wb).items():
        got = sum(1 for l in lines if l.source.startswith(sheet))
        checks.append(f'{sheet}: {got} lines read, Summary says {expected}' + ('' if got == expected else '  <-- differs'))

    write_review(out / 'review.xlsx', lines, checks, source.name)

    units = sum((l.qty if l.track == EACH else 1) for l in lines if l.include == 'Y')
    print(f'{len(lines)} lines, {units} assets to create by default, {len(site_by_number)} site photos')
    print(f'Review sheet: {out / "review.xlsx"}')
    for c in checks:
        print('  ' + c)


def apply_proposal(line, proposal, desc):
    if proposal and key(proposal[0]) == key(desc):
        _, line.name, line.category, line.track = proposal
    else:
        line.name, line.category, line.track = desc, '', EACH
        line.flags.append('No proposal for this line: check name and category')
    if key(line.name) != key(desc):
        line.flags.append('Name corrected')
    if line.qty <= 1:
        line.track = EACH
    sheet = line.ref[:3]
    if (sheet, int(line.ref[4:])) in UNCLEAR:
        line.flags.append('Name unclear: please confirm what this is')


def attach_photos(line, cell, row_pictures, site_by_digest, min_col):
    numbers, was_date = photo_numbers(cell)
    if was_date:
        line.flags.append(f'Photo No. was stored as a date; read as {", ".join(map(str, numbers))}')
    line.photos = list(dict.fromkeys(numbers))
    for col, data in row_pictures:
        if col < min_col:
            continue
        n = site_by_digest.get(digest(data))
        if n is None:
            line.extra_pictures.append(data)
        elif n not in line.photos:
            line.photos.append(n)
            line.flags.append(f'Photo {n} is in the row but not in Photo No.')


def choose_photo(line, site_by_number, out):
    for n in line.photos:
        if n in site_by_number:
            line.photo_file = f'photos/site/photo-{n}.jpg'
            break
    for k, data in enumerate(line.extra_pictures, 1):
        path = out / 'photos' / 'rows' / f'{line.ref}-{k}.jpg'
        save_jpeg(data, path)
        if not line.photo_file:
            line.photo_file = path.relative_to(out).as_posix()
    if line.catalogue is not None:
        path = out / 'photos' / 'catalogue' / f'{line.ref}.jpg'
        save_jpeg(line.catalogue, path)
        if not line.photo_file:
            line.photo_file = path.relative_to(out).as_posix()
            line.flags.append('Catalogue picture used (no site photo)')
    if not line.photos and not line.extra_pictures:
        line.details.insert(0, 'To verify (no site photo)')
        if 'Catalogue picture used (no site photo)' not in line.flags:
            line.flags.append('No site photo: marked "To verify"')


def summary_counts(wb):
    counts = {}
    ws = wb['Summary']
    for row in ws.iter_rows(min_row=3, values_only=True):
        if row[0] and isinstance(row[2], (int, float)) and row[0] != 'Site Photos':
            counts[norm(row[0])] = int(row[2])
    return counts


def write_review(path, lines, checks, source_name):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Assets'
    bold = Font(bold=True)
    head_fill = PatternFill('solid', fgColor='E8EAED')
    out_fill = PatternFill('solid', fgColor='F3F4F6')
    for i, (name, width) in enumerate(COLUMNS, 1):
        cell = ws.cell(1, i, name)
        cell.font, cell.fill = bold, head_fill
        cell.alignment = Alignment(vertical='center', wrap_text=True)
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.freeze_panes = 'E2'
    ws.row_dimensions[1].height = 30

    base = path.parent
    for r, line in enumerate(lines, 2):
        values = {
            'Include': line.include,
            'Ref': line.ref,
            'Source': line.source,
            'Name': line.name,
            'Name in workbook': line.original,
            'Qty': line.qty,
            'Track as': line.track,
            'Assets': f'=IF(B{r}="N",0,IF(H{r}="{EACH}",G{r},1))',
            'Asset ID': line.asset_id,
            'Department': line.department,
            'Category': line.category,
            'Location': line.location,
            'Supplier / brand': line.supplier,
            'Model': line.model,
            'Model year': line.model_year,
            'Serial no.': line.serial,
            'Tool no.': line.tool_no,
            'Unit price (QAR)': line.unit_price,
            'Description': ' · '.join(line.details),
            'Photo file': line.photo_file,
            'Flags': '\n'.join(line.flags),
        }
        for name, value in values.items():
            cell = ws.cell(r, COL[name], value)
            cell.alignment = Alignment(vertical='top', wrap_text=name in ('Name', 'Name in workbook', 'Description', 'Flags', 'Source'))
            if line.include == 'N':
                cell.fill = out_fill
        ws.cell(r, COL['Unit price (QAR)']).number_format = '#,##0'
        ws.row_dimensions[r].height = 66
        if line.photo_file:
            pic = thumbnail(base / line.photo_file)
            ws.add_image(pic, f'A{r}')

    last = len(lines) + 1
    lists = wb.create_sheet('Lists')
    for c, (title, values) in enumerate(
        [('Include', ['Y', 'N']), ('Track as', [EACH, ONE]), ('Department', DEPARTMENTS), ('Category', CATEGORIES), ('Location', LOCATIONS)], 1
    ):
        lists.cell(1, c, title).font = bold
        for i, v in enumerate(values, 2):
            lists.cell(i, c, v)
        letter = get_column_letter(c)
        strict = title in ('Include', 'Track as')
        dv = DataValidation(
            type='list',
            formula1=f'Lists!${letter}$2:${letter}${len(values) + 1}',
            allow_blank=not strict,
            showErrorMessage=True,
            errorStyle='stop' if strict else 'information',
            error=f'Pick a value from the list.' if strict else 'Not in the list: a new one will be created.',
        )
        ws.add_data_validation(dv)
        dv.add(f'{get_column_letter(COL[title])}2:{get_column_letter(COL[title])}{last}')
        lists.column_dimensions[letter].width = 28
    lists.sheet_state = 'hidden'

    readme = wb.create_sheet('Read me', 0)
    readme.column_dimensions['A'].width = 120
    text = [
        ('Bodyshop equipment import: review sheet', bold),
        (f'Made from "{source_name}". Check the Assets sheet, change anything, save, and send it back.', None),
        ('', None),
        ('Assets to create', bold),
        (f'=SUM(Assets!I2:I{last})', None),
        ('', None),
        ('Columns', bold),
        ('Include: Y to import the line, N to leave it out.', None),
        ('Track as: "Each unit" makes one asset per unit, each with its own QR label (Qty 14 = 14 assets). "One asset" makes a single asset that carries the quantity.', None),
        ('Asset ID: leave empty to get the next free ID when importing. The lifts keep their existing bay tags.', None),
        ('Department, Category, Location: pick from the list or type a new name; new ones are created on import.', None),
        ('Unit price (QAR): from the budget sheet. For a "One asset" line the asset gets Qty x unit price.', None),
        ('Description: shown on the asset and searchable. Lines without a site photo start with "To verify (no site photo)", so they can be found with a search.', None),
        ('Photo file: the picture the asset gets (photos folder next to this file). Change it to another file from the photos folder if a better one exists.', None),
        ('Flags: things to look at: corrected names, photos shared between lines, unclear names, missing photos.', None),
        ('', None),
        ('Checks', bold),
    ] + [(c, None) for c in checks]
    for i, (t, font) in enumerate(text, 1):
        cell = readme.cell(i, 1, t)
        cell.alignment = Alignment(wrap_text=True, vertical='top')
        if font:
            cell.font = font

    wb.save(path)


if __name__ == '__main__':
    main()
