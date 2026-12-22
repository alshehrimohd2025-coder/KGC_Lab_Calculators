/* ============================================================
   Clearing a cloudy flux tank — the arithmetic
   ------------------------------------------------------------
   Tank: 6.6 m long, 1.2 m wide, 3.5 m deep, so 27,720 L full and 79.2 L for
   every centimetre of depth.
   Iron: the kit reads 0–10 mg/L, so the sample is diluted first. What a fine
   filter paper holds back is the separated iron: unfiltered less filtered.
   Polymer: jar tests use a 0.1 % solution, 1 g/L, so 1 mL of it in 1 L of
   flux is 1 g/m³.
   Filtering: the filtered flux goes back into the same tank and mixes, so
   what is left after a time t is e^(−Qt/V), not zero after one tank volume.
   ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KGCFluxCleanCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const L_PER_CM = 79.2, DEPTH = 350, KIT_MAX = 10;
  const pos = v => typeof v === 'number' && isFinite(v) && v > 0;

  const volume = cm => (pos(cm) && cm <= DEPTH ? cm * L_PER_CM : null);
  const levelOf = litres => (pos(litres) ? litres / L_PER_CM : null);

  /** Kit reading in mg/L at a dilution of 1 in n → iron in the tank, g/L. */
  const iron = (reading, n) => (typeof reading === 'number' && isFinite(reading) && reading >= 0 && pos(n) ? reading * n / 1000 : null);
  const overRange = reading => reading >= KIT_MAX;

  /** Separated iron. Two readings a hair apart can cross; a real reversal is a mistake. */
  function separated(total, filtered, litres) {
    if (total == null || filtered == null) return null;
    const d = total - filtered;
    if (d < -Math.max(0.1, total * 0.1)) return { error: 'reversed' };
    const g = Math.max(0, d);
    return { gL: g, share: total > 0 ? g / total : 0, kg: litres ? g * litres / 1000 : null };
  }

  /** Best jar → tank: mL of 0.1 % solution in a jar of jarMl. */
  function dose(ml, jarMl, litres) {
    if (!pos(ml) || !pos(jarMl) || !pos(litres)) return null;
    const gm3 = ml / jarMl * 1000, grams = gm3 * litres / 1000;
    return { gm3: gm3, grams: grams, solutionL: grams };      // 0.1 % holds 1 g in every litre
  }

  /** Hours of circulation until the given share is out, at m³/h. */
  const hours = (litres, flow, share) => (pos(litres) && pos(flow) ? -Math.log(1 - share) * litres / 1000 / flow : null);

  return { L_PER_CM: L_PER_CM, DEPTH: DEPTH, volume: volume, levelOf: levelOf, iron: iron, overRange: overRange, separated: separated, dose: dose, hours: hours };
});
