// Satellite pictures are written while the server runs. `next start` only serves
// files that were in public/ when it started, so newer ones are read here.
// A picture made on another computer is missing on this one, so it is fetched
// again from Copernicus for the same area and months.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { admin } from '@/lib/db';
import { env } from '@/lib/env';
import { trueColorPng } from '@/lib/geo/sentinel';

export const dynamic = 'force-dynamic';

const png = (bytes: Buffer) =>
  new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' } });

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^(past|recent)\.png$/.test(file)) return new Response(null, { status: 404 });
  const dir = path.join(process.cwd(), 'public', 'sat', id);
  try {
    return png(await readFile(path.join(dir, file)));
  } catch {
    // not on this disk
  }

  try {
    if (!env.hasSatellite) return new Response(null, { status: 404 });
    const { data } = await admin.from('escalations').select('satellite').eq('id', id).single();
    const sat = data?.satellite;
    if (!sat?.bbox) return new Response(null, { status: 404 });
    // the same Oct to late-November window the agent uses for its pictures
    const year = file === 'past.png' ? '2018' : /(\d{4})$/.exec(sat.recent_period ?? '')?.[1];
    if (!year) return new Response(null, { status: 404 });
    const bytes = await trueColorPng(sat.bbox, `${year}-10-01`, `${year}-11-25`, 768);
    await mkdir(dir, { recursive: true }).then(() => writeFile(path.join(dir, file), bytes)).catch(() => {});
    return png(bytes);
  } catch (e) {
    console.error('satellite picture failed:', (e as Error).message);
    return new Response(null, { status: 404 });
  }
}
