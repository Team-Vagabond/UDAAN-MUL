// Refresh the saved rainfall file used when Open-Meteo is unreachable.
// Run: npm run rain:save
import { mkdir, writeFile } from 'node:fs/promises';
import { downloadRain } from '../lib/climate/rain-series';

async function main() {
  const series = await downloadRain();
  await mkdir('data', { recursive: true });
  await writeFile('data/rain-darchula.json', JSON.stringify(series));
  console.log(`saved ${series.values.length} days from ${series.start}, downloaded ${series.downloaded}`);
}
main();
