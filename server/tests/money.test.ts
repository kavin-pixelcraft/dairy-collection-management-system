import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateCollectionTotalPaise,
  calculateMilkRatePaise,
  centilitresToLitresString,
  litresToCentilitres,
  paiseToRupeesString,
  percentToTenths,
  rupeesToPaise,
  tenthsToPercentString,
} from '../src/utils/money';

describe('Fixed-point integer money, unit, and pricing math', () => {
  it('parses and formats rupees/paise without IEEE-754 float drift', () => {
    assert.equal(rupeesToPaise('19.99'), 1999);
    assert.equal(rupeesToPaise(19.99), 1999);
    assert.equal(rupeesToPaise('0.10') + rupeesToPaise('0.20'), 30);
    assert.equal(paiseToRupeesString(30), '0.30');
    assert.equal(paiseToRupeesString(5313), '53.13');
    assert.equal(paiseToRupeesString(-250), '-2.50');
  });

  it('parses and formats litres/centilitres and percentages/tenths', () => {
    assert.equal(litresToCentilitres('12.5'), 1250);
    assert.equal(litresToCentilitres('1.25'), 125);
    assert.equal(centilitresToLitresString(125), '1.25');

    assert.equal(percentToTenths('3.5'), 35);
    assert.equal(tenthsToPercentString(35), '3.5');
  });

  it('rejects excess decimal places and negative quantities', () => {
    assert.throws(() => rupeesToPaise('10.125'), /at most 2 decimal/);
    assert.throws(() => litresToCentilitres('-1.00'), /cannot be negative/);
    assert.throws(() => percentToTenths('4.25'), /at most 1 decimal/);
  });

  it('computes milk rate using integer Fat/SNF steps and enforces minimum floor rate', () => {
    // Base: ₹38.00 (3800) at 3.5% Fat (35) / 8.5% SNF (85); +30p per 0.1% Fat, +20p per 0.1% SNF
    const highQuality = calculateMilkRatePaise({
      baseRatePaise: 3800,
      baseFatTenths: 35,
      baseSnfTenths: 85,
      fatStepPaise: 30,
      snfStepPaise: 20,
      minRatePaise: 2500,
      fatTenths: 40, // +5 steps -> +150p
      snfTenths: 88, // +3 steps -> +60p
    });

    assert.equal(highQuality.fatSteps, 5);
    assert.equal(highQuality.snfSteps, 3);
    assert.equal(highQuality.rawRatePaise, 4010);
    assert.equal(highQuality.effectiveRatePaise, 4010);

    // Very low quality clamped to minRatePaise (2500)
    const lowQuality = calculateMilkRatePaise({
      baseRatePaise: 3800,
      baseFatTenths: 35,
      baseSnfTenths: 85,
      fatStepPaise: 30,
      snfStepPaise: 20,
      minRatePaise: 2500,
      fatTenths: 10, // -25 steps -> -750p
      snfTenths: 50, // -35 steps -> -700p -> raw = 2350
    });

    assert.equal(lowQuality.rawRatePaise, 2350);
    assert.equal(lowQuality.effectiveRatePaise, 2500);
  });

  it('calculates total collection amount using integer half-up rounding (invoice consistency)', () => {
    // 1.25 L (125 cL) * ₹42.50 (4250 paise) = 5312.5 paise -> half-up rounds to 5313 paise (₹53.13)
    assert.equal(calculateCollectionTotalPaise(125, 4250), 5313);

    // 1.24 L (124 cL) * ₹42.50 (4250 paise) = 5270.0 paise -> 5270 paise (₹52.70)
    assert.equal(calculateCollectionTotalPaise(124, 4250), 5270);

    // 1.01 L (101 cL) * ₹40.49 (4049 paise) = 4089.49 paise -> rounds down to 4089 paise
    assert.equal(calculateCollectionTotalPaise(101, 4049), 4089);
  });
});
