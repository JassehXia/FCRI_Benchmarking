"""Seat benchmark fields, their codes, and how a field is settled when no source gives a value.

Cell values written to fcri_features:
  a code such as PWR / MAN / 4WAY / O    documented value (O = has it, standard)
  "... OPTION"                           available only as an option or package
  NA                                     the car does not have it (or it cannot apply)
  ERR                                    we could not find the information
Numeric columns (msrp, weights) cannot hold NA/ERR; they stay empty and provenance says why.
"""
import ast
import json
from pathlib import Path

_config_path = Path(__file__).resolve().parents[2] / 'config/seat_features.json'
if not _config_path.exists():
    _config_path = Path(__file__).resolve().parents[1] / 'config/seat_features.json'
DICTIONARY = json.loads(_config_path.read_text())
FIELDS = list(DICTIONARY)

NA, ERR = 'NA', 'ERR'
NUMERIC = {'msrp', 'dr_wt', 'as_wt', 'mid_row_wt', 'rr_row_wt', 'total_weight'}
# Individual seat/row weights are practically never published; searching for them only burns time.
NOT_RESEARCHED = {'dr_wt', 'as_wt', 'mid_row_wt', 'rr_row_wt'}
OTHER = {'dr_other', 'as_other', 'mid_other', 'rr_other'}
# Filled only when a car has one (an optional seat, an unusual feature); blank is normal, so not a coverage gap.
# Honda's own spreadsheet fills them for only 16-37% of trims.
ONLY_WHEN_PRESENT = OTHER | {'optional_positions', 'mid_option_arrangement'}
# Equipment a manufacturer's full feature comparison lists whenever the car has it.
# Absent from that list means the car does not have it (NA). Every other field needs a source, else ERR.
EQUIPMENT = {
    'optional_positions',
    'dr_lumbar', 'dr_cush_ext', 'dr_bolster_adj', 'dr_memory', 'dr_massage',
    'as_height', 'as_tilt', 'as_lumbar', 'as_cush_ext', 'as_bolster_adj', 'as_memory', 'as_massage',
    'fr_heat', 'fr_avs', 'fr_res', 'fr_hr_speaker', 'fr_haptics',
    'mid_option_arrangement', 'mid_recline', 'mid_slide', 'mid_walk_in', 'mid_row_removable', 'mid_ctr_removable',
    'mid_remote_fold', 'mid_remote_raise', 'mid_heat', 'mid_avs', 'mid_massage', 'mid_zero_g', 'mid_ottoman',
    'rr_recline', 'rr_remote_fold', 'rr_remote_raise', 'rr_heat', 'rr_avs', 'rr_massage',
} | OTHER
# Premium equipment a spec page always lists when the trim has it. Absent from a complete official page -> NA (not_listed).
# Basic functions (recline, slide, walk-in, fold, removable rows) and rear entertainment are often left off spec pages:
# in the MPV check, inferring them from absence was wrong every time, so they still need a source.
NOT_LISTED_MEANS_NA = {f for f in EQUIPMENT if f.split('_', 1)[1] in {
    'massage', 'avs', 'heat', 'memory', 'ottoman', 'zero_g', 'remote_fold', 'remote_raise', 'hr_speaker', 'haptics',
    'bolster_adj', 'cush_ext', 'lumbar', 'ctr_removable', 'row_removable'}}
# mid_* is the 2nd seating row, rr_* the 3rd (per the field meanings in config/seat_features.json).
# A 2-row car's back seat therefore goes in mid_*, and rr_* is NA.
SECOND_ROW = {k for k in FIELDS if k.startswith('mid_')}
THIRD_ROW = {k for k in FIELDS if k.startswith('rr_')}
DEPENDS_ON = {'dr_memory_position_count': 'dr_memory', 'as_memory_position_count': 'as_memory',
              'mid_walk_in_type': 'mid_walk_in'}


def codes(key):
    description = DICTIONARY[key]['source_schema_description']
    marker = 'Common codes:'
    if marker not in description:
        return []
    try:
        return [str(c) for c in ast.literal_eval(description.split(marker, 1)[1].strip())][:8]
    except (ValueError, SyntaxError):
        return []


ADJUSTMENT_CODES = {'MAN', 'PWR', 'O', '2WAY', '4WAY', NA}
# Fields whose known codes are all adjustment codes take only those (not "Memory", "8-way"); fields whose codes are
# all numbers are counts. The rest (arrangements, materials, *_other) are free text.
CLOSED = {f for f in FIELDS if codes(f) and set(codes(f)) <= ADJUSTMENT_CODES | {'OPTION'}}
COUNTS = {f for f in FIELDS if codes(f) and all(c.isdigit() or c == NA for c in codes(f))}


def definitions(keys):
    return {k: {'meaning': DICTIONARY[k]['meaning'], 'example_codes': codes(k)} for k in keys}


def seat_rows(positions):
    """Number of seating rows implied by the seating capacity, or None when unknown."""
    try:
        seats = int(str(positions).split()[0])
    except (ValueError, IndexError):
        return None
    return 1 if seats <= 2 else 2 if seats <= 5 else 3
