// 插件列表：每个文件 export default (api) => ({ 钩子 })
import commands from './commands.js';
import touch from './touch.js';
import juice from './juice.js';
import tutorial from './tutorial.js';
import netcfg from './netcfg.js';
import look from './look.js';
import perf from './perf.js';
import bosses from './bosses.js';
import insight from './insight.js';
import atmos from './atmos.js';
import ambience from './ambience.js';
import props from './props.js';

export const PLUGINS = [perf, look, atmos, ambience, props, juice, commands, touch, tutorial, netcfg, bosses, insight];
