"""Independent numerical check of the Minitab study ZIP downloaded by Helios.

Use nested least-squares fits and integrate the F distribution numerically.
Only this offline test needs NumPy. No CAD runtime or statistics service.
"""
import csv
import io
import json
import math
import sys
import zipfile

import numpy as np


def fit(*terms):
    x = np.column_stack([np.ones(len(y)), *terms])
    beta, _, rank, _ = np.linalg.lstsq(x, y, rcond=None)
    return np.linalg.norm(y - x @ beta) ** 2, len(y) - rank


def subtract(larger, smaller):
    return larger[0] - smaller[0], larger[1] - smaller[1]


# F = (d2/d1) tan²(theta) turns the density into powers of sin and cos.
nodes, weights = np.polynomial.legendre.leggauss(96)


def tail(f, d1, d2):
    def integral(start):
        h = (math.pi / 2 - start) / 2
        theta = start + (nodes + 1) * h
        return h * (weights @ (np.sin(theta)**(d1-1) * np.cos(theta)**(d2-1)))

    return integral(math.atan(math.sqrt(f*d1/d2))) / integral(0)


path = sys.argv[1] if len(sys.argv) > 1 else 'artifacts/local/quality/gage-results.zip'
with zipfile.ZipFile(path) as z:
    result = json.loads(z.read('anova.json'))
    rows = list(csv.DictReader(io.StringIO(z.read('readings.tsv').decode()), delimiter='\t'))
assert len(rows) == 90


def indicators(key):
    labels = np.array([r[key] for r in rows])
    return labels[:, None] == np.unique(labels)


y = np.array([float(r['Measurement']) for r in rows])
part, operator = indicators('Part'), indicators('Operator')
assert (part.T.astype(int) @ operator == 3).all()
total = fit()
pooled = fit(part, operator)
within = fit((part[:, :, None] & operator[:, None, :]).reshape(len(y), -1))
interaction = subtract(pooled, within)
effects = [subtract(fit(operator), pooled), subtract(fit(part), pooled)]
errors = []


def compare(actual, expected):
    np.testing.assert_allclose(actual, expected, rtol=1e-10, atol=1e-13)
    errors.append(abs(actual - expected))


for name, terms, denominator in [('full', [*effects, interaction, within, total], interaction),
                                 ('reduced', [*effects, pooled, total], pooled)]:
    for i, ((ss, df), row) in enumerate(zip(terms, result[name], strict=True)):
        compare(row['df'], df)
        compare(row['ss'], ss)
        if i == len(terms)-1:
            continue
        compare(row['ms'], ss/df)
        if i < len(terms)-2:
            den, ddf = denominator if i < 2 else within
            f = (ss/df) / (den/ddf)
            compare(row['f'], f)
            compare(row['p'], tail(f, df, ddf))

print(f'{len(errors)} ANOVA fields verified by least squares and quadrature. Max absolute difference {max(errors):.3g}.')
