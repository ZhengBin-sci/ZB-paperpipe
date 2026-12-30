// Run with: node --test scripts/digitize/errorbars.test.js
// Pure pixel tests for the error-bar reader (no browser needed).
const test = require('node:test');
const assert = require('node:assert/strict');
const eb = require('./errorbars.js');

function canvas(w, h, fill = [255, 255, 255]) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
        data[i * 4] = fill[0];
        data[i * 4 + 1] = fill[1];
        data[i * 4 + 2] = fill[2];
        data[i * 4 + 3] = 255;
    }
    return { data, width: w, height: h };
}

function setPx(im, x, y, rgb) {
    if (x < 0 || y < 0 || x >= im.width || y >= im.height) return;
    const i = (y * im.width + x) * 4;
    im.data[i] = rgb[0];
    im.data[i + 1] = rgb[1];
    im.data[i + 2] = rgb[2];
}

function rect(im, x0, y0, x1, y1, rgb) {
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) setPx(im, x, y, rgb);
    }
}

function hline(im, x0, x1, y, rgb, thickness = 1) {
    for (let t = 0; t < thickness; t++) rect(im, x0, y + t, x1, y + t, rgb);
}

function vline(im, x, y0, y1, rgb, thickness = 1) {
    for (let t = 0; t < thickness; t++) rect(im, x + t, y0, x + t, y1, rgb);
}

test('normalize accepts shorthands and axis objects', () => {
    assert.equal(eb.normalize(null), null);
    assert.deepEqual(eb.normalize(true), { y: {} });
    assert.deepEqual(eb.normalize('both'), { x: {}, y: {} });
    assert.deepEqual(eb.normalize(['y']), { y: {} });
    assert.deepEqual(eb.normalize({ x: '#ff0000', y: { directions: 'upper' } }), {
        x: { color: '#ff0000' },
        y: { directions: 'upper' },
    });
    assert.deepEqual(eb.normalize({ y: { unknown: 1 } }), { y: { unknown: 1 } });
    assert.throws(() => eb.resolveConfig({ unknown: 1 }, 'xy'), /unknown/);
    assert.throws(() => eb.resolveConfig({ directions: 'sideways' }, 'xy'), /directions/);
});

test('resolveConfig supplies chart-specific bridge defaults', () => {
    assert.equal(eb.resolveConfig({}, 'bar').bridge, 2);
    assert.equal(eb.resolveConfig({}, 'xy').bridge, 12);
    assert.equal(eb.resolveConfig({ directions: 'plus' }, 'xy').directions, 'upper');
});

test('vertical whisker with caps: upper/lower endpoint values in data units', () => {
    const im = canvas(120, 120);
    const black = [0, 0, 0];
    vline(im, 60, 20, 90, black);
    hline(im, 52, 68, 20, black);
    hline(im, 52, 68, 90, black);
    const cfg = eb.resolveConfig({}, 'xy');
    const det = eb.createDetector(im, 120, 120, cfg);
    // value decreases downward: mean at y=55.5 is 44.5; ends at 20.5 and 90.5
    const valueAt = (coord) => 100 - coord;
    const r = eb.detectPoint(det, 'y', { x: 60.5, y: 55.5 }, { chart: 'xy', valueAt });
    assert.ok(r.found);
    assert.ok(r.sides.upper && r.sides.lower);
    assert.ok(Math.abs(r.sides.upper.value - 79.5) < 0.2, `upper ${r.sides.upper.value}`);
    assert.ok(Math.abs(r.sides.lower.value - 9.5) < 0.2, `lower ${r.sides.lower.value}`);
    assert.equal(r.sides.upper.cap, true);
    assert.equal(r.sides.lower.cap, true);
});

test('horizontal whisker: x upper/lower map to right/left', () => {
    const im = canvas(160, 120);
    const blue = [0, 0, 255];
    hline(im, 30, 130, 60, blue);
    vline(im, 30, 52, 68, blue);
    vline(im, 130, 52, 68, blue);
    const cfg = eb.resolveConfig({
        color: '#0000ff'
    }, 'xy');
    const det = eb.createDetector(im, 160, 120, cfg);
    const r = eb.detectPoint(det, 'x', { x: 70.5, y: 60.5 }, {
        chart: 'xy',
        valueAt: (coord) => coord / 10,
    });
    assert.ok(r.found);
    // mean 7.05, ends 3.05 and 13.05
    assert.ok(Math.abs(r.sides.lower.value - 3.05) < 0.2, `left ${r.sides.lower.value}`);
    assert.ok(Math.abs(r.sides.upper.value - 13.05) < 0.2, `right ${r.sides.upper.value}`);
});

test('marker gap around the point is bridged', () => {
    const im = canvas(120, 120);
    const black = [0, 0, 0];
    // whisker hidden by a marker in rows 47..64; bridge default for XY is 12
    rect(im, 60, 20, 60, 46, black);
    rect(im, 60, 65, 60, 90, black);
    hline(im, 52, 68, 20, black);
    hline(im, 52, 68, 90, black);
    const cfg = eb.resolveConfig({}, 'xy');
    const det = eb.createDetector(im, 120, 120, cfg);
    const r = eb.detectPoint(det, 'y', { x: 60.5, y: 55.5 }, {
        chart: 'xy',
        valueAt: (coord) => 100 - coord,
    });
    assert.ok(r.found);
    assert.ok(Math.abs(r.sides.upper.value - 79.5) < 0.2);
    assert.ok(Math.abs(r.sides.lower.value - 9.5) < 0.2);
});

test('a one-sided bar whisker does not read the bar top as the hidden half', () => {
    const im = canvas(140, 140);
    const black = [0, 0, 0];
    const grey = [190, 190, 190];
    // filled bar: body rows 61..120, columns 40..100; top edge is dark at row 60
    rect(im, 40, 61, 100, 120, grey);
    rect(im, 40, 60, 100, 60, black);
    // only the upper whisker exists, from the bar top up to the cap
    rect(im, 70, 25, 70, 59, black);
    hline(im, 62, 78, 25, black);
    const cfg = eb.resolveConfig({
        directions: 'auto'
    }, 'bar');
    const det = eb.createDetector(im, 140, 140, cfg);
    const r = eb.detectPoint(det, 'y', { x: 70.5, y: 60.5 }, {
        chart: 'bar',
        valueAt: (coord) => 200 - coord, // baseline value 0 at y=200
    });
    assert.ok(r.found);
    assert.ok(r.sides.upper, 'upper whisker should be read');
    assert.ok(Math.abs(r.sides.upper.value - 174.5) < 0.3, `upper ${r.sides.upper.value}`);
    assert.equal(r.sides.lower, null, 'hidden lower half must stay missing');
});

test('inverted value axes keep upper/lower in data direction', () => {
    const im = canvas(120, 120);
    const black = [0, 0, 0];
    vline(im, 60, 30, 90, black);
    hline(im, 52, 68, 30, black);
    hline(im, 52, 68, 90, black);
    const cfg = eb.resolveConfig({}, 'xy');
    const det = eb.createDetector(im, 120, 120, cfg);
    // value increases downward (inverted screen y axis)
    const r = eb.detectPoint(det, 'y', { x: 60.5, y: 60.5 }, {
        chart: 'xy',
        valueAt: (coord) => coord,
    });
    assert.ok(r.found);
    // upper endpoint is the larger data value: y=90.5 => 90.5; lower is y=30.5 => 30.5
    assert.ok(Math.abs(r.sides.upper.value - 90.5) < 0.2);
    assert.ok(Math.abs(r.sides.lower.value - 30.5) < 0.2);
    assert.ok(r.sides.upper.endpoint > r.origin);
});
