/**
 * check-strategy-backtest-dead-end.ts — Chris, Dec 12, 2026: "strategy
 * builder hub once I get to the backtest page nothing happens no button
 * to start the back test just goes no where."
 *
 * Root cause: Studio builder/advanced/engine/ABBA paths set `spec` but
 * leave `customizedStrategy` null, while the backtest step rendered only
 * `{customizedStrategy && (...Run Backtest...)}` — blank page. Wizard had
 * the same blank-step pattern on configure/backtest/results.
 *
 * Pins: no blank steps, guarded step navigation, Run Backtest reachable
 * for spec strategies, sticky run footer, SW v337.
 * Run: npx tsx scripts/check-strategy-backtest-dead-end.ts
 */
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
function check(name: string, ok: boolean) {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}`); }
}

const studio = readFileSync('client/src/pages/strategy-studio.tsx', 'utf8');
const wizard = readFileSync('client/src/pages/strategy-wizard.tsx', 'utf8');
const sw = readFileSync('client/public/sw.js', 'utf8');

console.log('Studio (Strategy Builder Hub)');
check('backtest renders for spec strategies, not only customizedStrategy',
  studio.includes("!(spec || customizedStrategy) ? emptyStep('backtest')"));
check('configure has empty state', studio.includes("emptyStep('configure')"));
check('empty state copy + way back', studio.includes('Pick or build a strategy first') && studio.includes("setCurrentStep('select')"));
check('step header guarded (goToStep)', studio.includes('const goToStep') && studio.includes('goToStep(step.id as WizardStep)'));
check('results empty-state routes through guard', studio.includes("onClick={() => goToStep('backtest')}"));
check('run handler never silently returns', studio.includes('if (!spec && !customizedStrategy)'));
check('sticky Run Backtest footer', studio.includes('sticky bottom-0'));
check('backtest errors surface (toast + inline)', studio.includes('setBtError(msg)') && studio.includes('Backtest failed'));

console.log('Wizard');
check('configure empty state', wizard.includes("emptyStep('configure')"));
check('backtest empty state', wizard.includes("emptyStep('backtest')"));
check('results empty state', wizard.includes("emptyStep('review')"));
check('step header guarded (goToStep)', wizard.includes('const goToStep') && wizard.includes('goToStep(step.id as WizardStep)'));
check('run handler never silently returns', wizard.includes("title: 'Pick a strategy first'"));
check('sticky Run Backtest footer', wizard.includes('sticky bottom-0'));
check('backtest errors surface (toast)', wizard.includes('Backtest Failed'));

console.log('SW');
check('cache bumped to vedd-v339', sw.includes("vedd-v339"));

console.log(`\n${pass}/${pass + fail} checks passed`);
if (fail) process.exit(1);
