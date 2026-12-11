// 地图入口：按 id 分发到 js/maps/*.js
import * as temple from './maps/temple.js';
import * as bamboo from './maps/bamboo.js';
import * as snow from './maps/snow.js';
import * as town from './maps/town.js';
import * as maple from './maps/maple.js';

const ALL = [temple, bamboo, snow, town, maple];

export const MAPS = ALL.map(m => m.INFO);

export function buildWorld(scene, renderer, mapId) {
  const mod = ALL.find(m => m.INFO.id === mapId) || ALL[0];
  return mod.build(scene, renderer);
}
