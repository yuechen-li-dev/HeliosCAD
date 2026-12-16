"""Verify the browser exports and SDK control cases using NumPy and SciPy (offline)."""
import json
import zipfile
from pathlib import Path

import numpy as np
from scipy import special, stats

root = Path('artifacts/local/quality')
cases = json.loads((root / 'capability-controls.json').read_text())
for name in ['piston-report', 'piston-singles', 'bore-drift']:
    with zipfile.ZipFile(root / (name+'.zip')) as z:
        cases[name] = json.loads(z.read('study.json'))


def c4(df):
    return np.sqrt(2/df) * np.exp(special.gammaln((df+1)/2) - special.gammaln(df/2))


def close(actual, expected):
    np.testing.assert_allclose(actual, expected, rtol=1e-8, atol=1e-10)


def chart(actual, points, center, span, start, nonnegative):
    low, high = center-span, center+span
    if nonnegative:
        low = max(0, low)
    close(actual['points'], points)
    close([actual['center'], actual['lcl'], actual['ucl']], [center, low, high])
    assert actual['start'] == start
    assert actual['outside'] == list(start + np.where((points < low) | (points > high))[0])
    windows = np.lib.stride_tricks.sliding_window_view
    # Resolve ties before counting consecutive signs, e.g. the center group of a symmetric ramp.
    side = windows(points-center, 9)
    trend = windows(np.diff(points), 5)
    for key, group, offset in [('runs', side, 8), ('trends', trend, 5)]:
        hits = np.all(group > 1e-12, axis=1) | np.all(group < -1e-12, axis=1)
        assert actual[key] == list(start + offset + np.where(hits)[0]), (key,actual[key])


def verify(study, result, **_):
    x = np.array([r['value'] for r in study['readings']])
    size, lo, hi = study['size'], study['lower'], study['upper']
    avg, sd = x.mean(), x.std(ddof=1)
    close(result['mean'], avg)
    assert result['below'] == (0 if lo is None else np.sum(x < lo))
    assert result['above'] == (0 if hi is None else np.sum(x > hi))
    df = len(x) - len(x)//size
    if size == 1:
        mr = np.abs(np.diff(x))
        within = mr.mean()/1.128
        chart(result['location'], x, avg, 3*within, 1, False)
        chart(result['spread'], mr, mr.mean(), 2.267*mr.mean(), 2, True)
    else:
        groups = x.reshape((-1, size))
        s = groups.std(axis=1, ddof=1)
        within = np.sqrt(np.mean(s**2)) / (c4(df) if study['correctBias'] else 1)
        scale = s.mean()/c4(size-1)
        chart(result['location'], groups.mean(axis=1), avg, 3*scale/np.sqrt(size), 1, False)
        chart(result['spread'], s, s.mean(), 3*scale*np.sqrt(1-c4(size-1)**2), 1, True)
    if sd:
        n = len(x)
        if study['target'] is not None and lo is not None and hi is not None:
            target = study['target']
            close(result['cpm'], min(target-lo,hi-target)/(3*np.sqrt(np.mean((x-target)**2))))
        ad = stats.anderson(x, 'norm').statistic * (1+.75/n+2.25/n**2)
        close(result['adjustedAd'], ad)
        corr = np.correlate(x-avg, x-avg, 'full')
        close(result['lagOne'], corr[n]/corr[n-1])
    for key, sigma, dof in [('within',within,df), ('overall',sd,len(x)-1)]:
        v = result[key]
        close(v['sigma'], sigma)
        if not sigma:
            assert v['critical'] is None
            continue
        if lo is None or hi is None:
            assert v['potential'] is None
        else:
            close(v['potential'], (hi-lo)/(6*sigma))
        z = []
        if lo is not None:
            z.append((avg-lo)/sigma)
            close(v['lower'], z[-1]/3)
            close(v['belowPpm'], stats.norm.sf(z[-1])*1e6)
        if hi is not None:
            z.append((hi-avg)/sigma)
            close(v['upper'], z[-1]/3)
            close(v['abovePpm'], stats.norm.sf(z[-1])*1e6)
        k = min(z)/3
        close(v['critical'], k)
        if dof >= 25:
            close(v['lower95'], k-stats.norm.ppf(.95)*np.sqrt(1/(9*len(x))+k*k/(2*dof)))
        else:
            assert v['lower95'] is None


for name, run in cases.items():
    verify(**run)
    expected = 'Hold'
    if name in ('reviewed', 'oneLimit'):
        expected = 'Meets policy'
    if name in ('outside', 'conservative'):
        expected = 'Does not meet policy'
    assert run['result']['decision'] == expected
    cause = {'mixed':'Mixed process', 'coarse':'resolution', 'nonNormal':'Normality',
             'constant':'Zero variation', 'singles':'Control chart', 'bore-drift':'Control chart'}
    if name in cause:
        assert any(cause[name] in message for message in run['result']['holds'])
    print(name, expected)
