import { buildWayside } from './wayside.js';
import { buildBicycle } from './bicycle.js';
import { buildTruck } from './truck.js';
import { makeSurfaces } from './materials.js';
import { buildLines } from './lines.js';
import { buildStreet } from './street.js';

export function buildProps(ctx) {
  const surfaces = makeSurfaces(ctx.random(4816), ctx);
  buildLines(ctx, surfaces);
  buildStreet(ctx, surfaces);
  buildTruck(ctx, surfaces);
  buildBicycle(ctx, surfaces);
  buildWayside(ctx, surfaces);
}
